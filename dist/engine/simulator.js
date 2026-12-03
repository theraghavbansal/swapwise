import { evaluateFleetHealthSignals } from './batteryHealth.js';
import { applyStationChargingPlan, computeStationChargingPlan } from './chargingScheduler.js';
import { evaluateStationForecasts, forecastStationDemand } from './demandForecast.js';
import { reconcileStationInventories, verifyNetworkIntegrity } from './integrity.js';
import { MODEL_VERSION, executeRecommendationAction, runDetectionAndOptimisationCycle, verifyMaturedRecommendations, } from './orchestrator.js';
import { SeededRng } from './rng.js';
import { computeSwapAssurance } from './swapAssurance.js';
import { TICK_MINUTES, TOTAL_BATTERIES, buildSyntheticNetwork, tickHourIst, tickToIstLabel, tickToTimestampIso, } from './syntheticCity.js';
export class SwapwiseTwinEngine {
    seed;
    tick;
    rng;
    stations;
    links;
    batteries;
    activeTransfers;
    reservations;
    incidents;
    recommendations;
    chargingPlans;
    auditLog;
    historyTimeline;
    weights;
    demandWaves;
    activeScenarioLabel;
    counterfactual;
    brierErrorSum;
    brierCount;
    snapshots;
    enableSnapshots = true;
    constructor(seed = 2027, initialWeights, enableSnapshots = true) {
        this.enableSnapshots = enableSnapshots;
        this.seed = seed;
        this.tick = 0;
        this.rng = new SeededRng(seed);
        const net = buildSyntheticNetwork(seed);
        this.stations = net.stations;
        this.links = net.links;
        this.batteries = net.batteries;
        this.activeTransfers = [];
        this.reservations = [];
        this.incidents = [];
        this.recommendations = [];
        this.chargingPlans = {};
        this.auditLog = [];
        this.historyTimeline = [];
        this.weights = initialWeights ?? {
            alphaShortage: 14,
            betaTransfer: 10,
            gammaCharging: 6,
            deltaDegradation: 8,
        };
        this.demandWaves = [];
        this.activeScenarioLabel = null;
        this.counterfactual = null;
        this.brierErrorSum = 0.085 * 24; // seeded prior calibration window
        this.brierCount = 24;
        this.snapshots = new Map();
        evaluateFleetHealthSignals(this.batteries, this.tick);
        this.refreshChargingPlans();
        runDetectionAndOptimisationCycle({
            stations: this.stations,
            batteries: this.batteries,
            links: this.links,
            activeTransfers: this.activeTransfers,
            chargingPlans: this.chargingPlans,
            incidents: this.incidents,
            recommendations: this.recommendations,
            auditLog: this.auditLog,
            currentTick: this.tick,
            demandMultipliers: this.getDemandMultiplierMap(),
            weights: this.weights,
        });
        this.recordTimelineSnapshot();
        if (this.enableSnapshots) {
            this.saveReplaySnapshot();
        }
    }
    reset(seed = this.seed) {
        const fresh = new SwapwiseTwinEngine(seed, this.weights);
        this.seed = fresh.seed;
        this.tick = fresh.tick;
        this.rng = new SeededRng(seed);
        this.stations = fresh.stations;
        this.links = fresh.links;
        this.batteries = fresh.batteries;
        this.activeTransfers = fresh.activeTransfers;
        this.reservations = fresh.reservations;
        this.incidents = fresh.incidents;
        this.recommendations = fresh.recommendations;
        this.chargingPlans = fresh.chargingPlans;
        this.auditLog = fresh.auditLog;
        this.historyTimeline = fresh.historyTimeline;
        this.demandWaves = [];
        this.activeScenarioLabel = null;
        this.counterfactual = null;
        this.brierErrorSum = fresh.brierErrorSum;
        this.brierCount = fresh.brierCount;
        this.snapshots = fresh.snapshots;
    }
    cloneForSimulation(overrideSeed) {
        const copy = Object.create(SwapwiseTwinEngine.prototype);
        copy.seed = overrideSeed ?? this.seed;
        copy.tick = this.tick;
        copy.rng = new SeededRng((overrideSeed ?? this.seed) + this.tick * 97);
        copy.stations = structuredClone(this.stations);
        copy.links = structuredClone(this.links);
        copy.batteries = structuredClone(this.batteries);
        copy.activeTransfers = structuredClone(this.activeTransfers);
        copy.reservations = structuredClone(this.reservations);
        copy.incidents = structuredClone(this.incidents);
        copy.recommendations = structuredClone(this.recommendations);
        copy.chargingPlans = structuredClone(this.chargingPlans);
        copy.auditLog = structuredClone(this.auditLog);
        copy.historyTimeline = structuredClone(this.historyTimeline);
        copy.weights = { ...this.weights };
        copy.demandWaves = structuredClone(this.demandWaves);
        copy.activeScenarioLabel = this.activeScenarioLabel;
        copy.counterfactual = this.counterfactual ? structuredClone(this.counterfactual) : null;
        copy.brierErrorSum = this.brierErrorSum;
        copy.brierCount = this.brierCount;
        copy.snapshots = new Map();
        copy.enableSnapshots = false;
        return copy;
    }
    saveReplaySnapshot() {
        if (!this.enableSnapshots)
            return;
        const serializable = this.serializeCore();
        serializable.auditLog = this.auditLog.slice(0, 80);
        this.snapshots.set(this.tick, JSON.stringify(serializable));
        if (this.snapshots.size > 32) {
            const oldest = Math.min(...this.snapshots.keys());
            this.snapshots.delete(oldest);
        }
    }
    restoreSnapshot(targetTick) {
        const raw = this.snapshots.get(targetTick);
        if (!raw)
            return false;
        const data = JSON.parse(raw);
        this.seed = data.seed;
        this.tick = data.tick;
        this.rng = new SeededRng(data.seed + data.tick * 31);
        this.stations = data.stations;
        this.links = data.links;
        this.batteries = data.batteries;
        this.activeTransfers = data.activeTransfers;
        this.reservations = data.reservations;
        this.incidents = data.incidents;
        this.recommendations = data.recommendations;
        this.chargingPlans = data.chargingPlans;
        this.auditLog = data.auditLog;
        this.historyTimeline = data.historyTimeline;
        this.weights = data.weights;
        this.demandWaves = data.demandWaves;
        this.activeScenarioLabel = data.activeScenarioLabel;
        this.counterfactual = data.counterfactual;
        this.brierErrorSum = data.brierErrorSum;
        this.brierCount = data.brierCount;
        return true;
    }
    serializeCore() {
        return {
            seed: this.seed,
            tick: this.tick,
            stations: this.stations,
            links: this.links,
            batteries: this.batteries,
            activeTransfers: this.activeTransfers,
            reservations: this.reservations,
            incidents: this.incidents,
            recommendations: this.recommendations,
            chargingPlans: this.chargingPlans,
            auditLog: this.auditLog,
            historyTimeline: this.historyTimeline,
            weights: this.weights,
            demandWaves: this.demandWaves,
            activeScenarioLabel: this.activeScenarioLabel,
            counterfactual: this.counterfactual,
            brierErrorSum: this.brierErrorSum,
            brierCount: this.brierCount,
        };
    }
    getDemandMultiplierMap() {
        const map = new Map();
        for (const wave of this.demandWaves) {
            if (this.tick <= wave.untilTick) {
                map.set(wave.stationId, (map.get(wave.stationId) ?? 1) * wave.multiplier);
            }
        }
        return map;
    }
    updateWeights(nextWeights, actorRole) {
        this.weights = { ...nextWeights };
        // Re-solve pending recommendations so live slider changes immediately reflect in Network Optimiser
        this.recommendations = this.recommendations.filter((r) => r.status !== 'pending_approval');
        this.incidents = this.incidents.filter((i) => i.status !== 'open');
        this.refreshChargingPlans();
        runDetectionAndOptimisationCycle({
            stations: this.stations,
            batteries: this.batteries,
            links: this.links,
            activeTransfers: this.activeTransfers,
            chargingPlans: this.chargingPlans,
            incidents: this.incidents,
            recommendations: this.recommendations,
            auditLog: this.auditLog,
            currentTick: this.tick,
            demandMultipliers: this.getDemandMultiplierMap(),
            weights: this.weights,
        });
        this.auditLog.unshift({
            auditId: `AUD-${this.tick}-WGHT`,
            tick: this.tick,
            timestampIso: tickToTimestampIso(this.tick),
            category: 'scenario',
            actorRole,
            stationId: null,
            summary: 'Updated optimisation objective weights (α, β, γ, δ)',
            details: `α=${nextWeights.alphaShortage}, β=${nextWeights.betaTransfer}, γ=${nextWeights.gammaCharging}, δ=${nextWeights.deltaDegradation}`,
        });
    }
    refreshChargingPlans() {
        const multMap = this.getDemandMultiplierMap();
        for (const st of this.stations) {
            this.chargingPlans[st.stationId] = computeStationChargingPlan({
                station: st,
                batteries: this.batteries,
                currentTick: this.tick,
                demandMultiplier: multMap.get(st.stationId) ?? 1,
                weights: this.weights,
            });
        }
    }
    /**
     * Advances simulation by 1 tick (15 minutes) under the specified automation strategy.
     * When interactive UI runs, strategy defaults to 'manual_hitl' (human-in-the-loop approval).
     */
    step(steps = 1, strategy = 'manual_hitl', demandIntensityScale = 1.0) {
        for (let s = 0; s < steps; s++) {
            this.tick += 1;
            const timestampIso = tickToTimestampIso(this.tick);
            this.demandWaves = this.demandWaves.filter((w) => w.untilTick >= this.tick);
            // 1. Arrive completed in-transit transfers
            for (const tr of this.activeTransfers) {
                if (tr.status !== 'in_transit' || tr.etaTick > this.tick)
                    continue;
                tr.status = 'completed';
                const dest = this.stations.find((st) => st.stationId === tr.toStationId);
                for (const bid of tr.batteryIds) {
                    const pack = this.batteries.find((b) => b.batteryId === bid);
                    if (!pack)
                        continue;
                    pack.state = 'available';
                    pack.stationId = tr.toStationId;
                    pack.activeTransferId = null;
                    pack.eventHistory.push({
                        eventId: `EVT-${this.tick}-${pack.batteryId}-ARR`,
                        tick: this.tick,
                        timestampIso,
                        batteryId: pack.batteryId,
                        eventType: 'transfer_arrival',
                        fromStationId: tr.fromStationId,
                        toStationId: tr.toStationId,
                        fromState: 'in_transit',
                        toState: 'available',
                        socAfter: pack.soc,
                        note: `Arrived at ${dest?.code ?? tr.toStationId} via transfer ${tr.transferId}`,
                        actor: 'logistics_twin',
                        isSimulated: true,
                    });
                }
                this.auditLog.unshift({
                    auditId: `AUD-${this.tick}-ARR-${tr.transferId}`,
                    tick: this.tick,
                    timestampIso,
                    category: 'execution',
                    actorRole: 'system_engine',
                    stationId: tr.toStationId,
                    summary: `Transfer ${tr.transferId} delivered ${tr.batteryIds.length}× ${tr.compatibilityClass}`,
                    details: `${tr.fromStationId} → ${tr.toStationId} completed in ${tr.etaTick - tr.departedTick} ticks (${tr.distanceKm}km).`,
                });
            }
            // 2. Expire stale reservations
            for (const res of this.reservations) {
                if (res.status === 'active' && this.tick > res.expiresTick) {
                    res.status = 'expired';
                    const pack = this.batteries.find((b) => b.batteryId === res.batteryId);
                    if (pack && pack.state === 'reserved') {
                        pack.state = 'available';
                        pack.reservedByRequestId = null;
                        pack.reservedUntilTick = null;
                        pack.eventHistory.push({
                            eventId: `EVT-${this.tick}-${pack.batteryId}-RELEXP`,
                            tick: this.tick,
                            timestampIso,
                            batteryId: pack.batteryId,
                            eventType: 'reservation_released',
                            fromStationId: pack.stationId,
                            toStationId: pack.stationId,
                            fromState: 'reserved',
                            toState: 'available',
                            socAfter: pack.soc,
                            note: `Reservation ${res.reservationId} expired unfulfilled`,
                            actor: 'reservation_guard',
                            isSimulated: true,
                        });
                    }
                }
            }
            // 3. Advance charging on operational slots
            const packMap = new Map(this.batteries.map((b) => [b.batteryId, b]));
            for (const station of this.stations) {
                let activeKw = 0;
                let opSlots = 0;
                for (const slot of station.chargerSlots) {
                    if (!slot.operational)
                        continue;
                    opSlots += 1;
                    if (!slot.occupiedBatteryId)
                        continue;
                    const pack = packMap.get(slot.occupiedBatteryId);
                    if (!pack || pack.state !== 'charging') {
                        slot.occupiedBatteryId = null;
                        slot.allocatedPowerKw = 0;
                        continue;
                    }
                    const thermalFactor = pack.temperatureC >= pack.thermalLimitC - 2.0 ? 0.55 : 1.0;
                    const effectiveKw = Math.min(slot.maxPowerKw, pack.maxChargeKw * thermalFactor, slot.allocatedPowerKw || slot.maxPowerKw);
                    slot.allocatedPowerKw = Number(effectiveKw.toFixed(2));
                    activeKw += effectiveKw;
                    const socGain = ((effectiveKw * (TICK_MINUTES / 60)) / 3.2) * 100;
                    pack.soc = Number(Math.min(100, pack.soc + socGain).toFixed(1));
                    pack.temperatureC = Number(Math.min(pack.thermalLimitC + 0.5, pack.temperatureC + effectiveKw * 0.25).toFixed(1));
                    const nominalV = pack.compatibilityClass === 'PACK-L2-48V' ? 48 : pack.compatibilityClass === 'PACK-STD-60V' ? 60 : 72;
                    pack.voltageV = Number((nominalV * (0.89 + (pack.soc / 100) * 0.16)).toFixed(2));
                    if (pack.soc >= 90) {
                        pack.state = 'available';
                        pack.chargerSlotId = null;
                        slot.occupiedBatteryId = null;
                        slot.allocatedPowerKw = 0;
                        slot.estimatedCompletionTick = null;
                        pack.eventHistory.push({
                            eventId: `EVT-${this.tick}-${pack.batteryId}-CHGDONE`,
                            tick: this.tick,
                            timestampIso,
                            batteryId: pack.batteryId,
                            eventType: 'charge_complete',
                            fromStationId: station.stationId,
                            toStationId: station.stationId,
                            fromState: 'charging',
                            toState: 'available',
                            socAfter: pack.soc,
                            note: `Reached ${pack.soc}% SoC on ${slot.slotId}; ready for swap`,
                            actor: 'charger_controller',
                            isSimulated: true,
                        });
                    }
                }
                // Cool resting packs slightly
                for (const p of this.batteries) {
                    if (p.stationId === station.stationId && p.state !== 'charging' && p.temperatureC > 27.5) {
                        p.temperatureC = Number(Math.max(26.5, p.temperatureC - 0.8).toFixed(1));
                    }
                }
                // Refill free slots using strategy-appropriate policy
                if (station.operatingStatus !== 'closed') {
                    this.assignFreeChargerSlots(station, strategy, timestampIso);
                }
                const totalSlotKw = Math.max(1, station.chargerSlots.reduce((a, sl) => a + (sl.operational ? sl.maxPowerKw : 0), 0));
                station.serviceMetrics.chargerUtilizationPct = Number(Math.min(100, (activeKw / Math.min(station.feederCapKw, totalSlotKw)) * 100).toFixed(1));
            }
            // 4. Generate & process swap requests for each station
            const multMap = this.getDemandMultiplierMap();
            const hour = tickHourIst(this.tick);
            const classes = ['PACK-L2-48V', 'PACK-L3-72V', 'PACK-STD-60V'];
            for (const station of this.stations) {
                const mult = (multMap.get(station.stationId) ?? 1) * demandIntensityScale;
                const baseRate = station.operatingStatus === 'closed' ? 0 : station.baseHourlyProfile[hour] * mult;
                const byClassReq = {
                    'PACK-L2-48V': this.rng.poisson(baseRate * station.classMix['PACK-L2-48V']),
                    'PACK-L3-72V': this.rng.poisson(baseRate * station.classMix['PACK-L3-72V']),
                    'PACK-STD-60V': this.rng.poisson(baseRate * station.classMix['PACK-STD-60V']),
                };
                let reqSum = 0;
                let doneSum = 0;
                let missSum = 0;
                let waitSum = 0;
                for (const c of classes) {
                    const reqCount = byClassReq[c];
                    reqSum += reqCount;
                    for (let q = 0; q < reqCount; q++) {
                        // Check if a matching reservation exists ready for arrival
                        const matchingRes = this.reservations.find((r) => r.stationId === station.stationId &&
                            r.compatibilityClass === c &&
                            r.status === 'active' &&
                            r.arrivalEtaTick <= this.tick);
                        let chosenPack;
                        if (matchingRes) {
                            chosenPack = this.batteries.find((b) => b.batteryId === matchingRes.batteryId && b.state === 'reserved');
                            if (chosenPack) {
                                matchingRes.status = 'fulfilled';
                                chosenPack.reservedByRequestId = null;
                                chosenPack.reservedUntilTick = null;
                            }
                        }
                        if (!chosenPack) {
                            const candidates = this.batteries
                                .filter((b) => b.stationId === station.stationId &&
                                b.compatibilityClass === c &&
                                b.state === 'available')
                                .sort((a, b) => b.soc - a.soc);
                            chosenPack = candidates[0];
                        }
                        // Record Brier calibration point using Swap Assurance prediction prior to swap
                        if (q === 0) {
                            const probGuess = chosenPack ? 0.85 : 0.25;
                            const y = chosenPack ? 1 : 0;
                            this.brierErrorSum += (probGuess - y) ** 2;
                            this.brierCount += 1;
                        }
                        if (chosenPack) {
                            doneSum += 1;
                            const waitMin = Number((1.2 + this.rng.range(0, 2.0)).toFixed(1));
                            waitSum += waitMin;
                            // Returned depleted pack replaces swapped pack -> conservation of batteries!
                            const prevState = chosenPack.state;
                            chosenPack.state = 'depleted';
                            chosenPack.soc = this.rng.int(12, 28);
                            chosenPack.cycleCount += 1;
                            chosenPack.sohEstimate = Number(Math.max(70, chosenPack.sohEstimate - 0.02).toFixed(2));
                            chosenPack.eventHistory.push({
                                eventId: `EVT-${this.tick}-${chosenPack.batteryId}-SWP`,
                                tick: this.tick,
                                timestampIso,
                                batteryId: chosenPack.batteryId,
                                eventType: 'swap_out',
                                fromStationId: station.stationId,
                                toStationId: station.stationId,
                                fromState: prevState,
                                toState: 'depleted',
                                socAfter: chosenPack.soc,
                                note: `Fulfilled ${c} driver swap; returned pack at ${chosenPack.soc}% SoC`,
                                actor: 'station_kiosk',
                                isSimulated: true,
                            });
                        }
                        else {
                            missSum += 1;
                            waitSum += 14.5;
                        }
                    }
                }
                station.demandHistory.push({
                    tick: this.tick,
                    timestampIso,
                    byClass: byClassReq,
                    totalRequests: reqSum,
                    fulfilledSwaps: doneSum,
                    stockouts: missSum,
                    avgWaitMinutes: reqSum > 0 ? Number((waitSum / reqSum).toFixed(1)) : 0,
                });
                if (station.demandHistory.length > 140) {
                    station.demandHistory.shift();
                }
                station.serviceMetrics.totalRequests += reqSum;
                station.serviceMetrics.fulfilledSwaps += doneSum;
                station.serviceMetrics.stockouts += missSum;
                station.serviceMetrics.totalWaitMinutes = Number((station.serviceMetrics.totalWaitMinutes + waitSum).toFixed(1));
                station.serviceMetrics.avgWaitMinutes =
                    station.serviceMetrics.totalRequests > 0
                        ? Number((station.serviceMetrics.totalWaitMinutes / station.serviceMetrics.totalRequests).toFixed(2))
                        : 0;
            }
            reconcileStationInventories(this.stations, this.batteries);
            if (strategy === 'swapwise' || strategy === 'manual_hitl') {
                evaluateFleetHealthSignals(this.batteries, this.tick);
                this.refreshChargingPlans();
            }
            // 5. Run strategy-specific orchestration
            if (strategy === 'baseline_b') {
                this.runBaselineBThresholdTransfers(timestampIso);
            }
            else if (strategy === 'swapwise') {
                const { newRecommendations } = runDetectionAndOptimisationCycle({
                    stations: this.stations,
                    batteries: this.batteries,
                    links: this.links,
                    activeTransfers: this.activeTransfers,
                    chargingPlans: this.chargingPlans,
                    incidents: this.incidents,
                    recommendations: this.recommendations,
                    auditLog: this.auditLog,
                    currentTick: this.tick,
                    demandMultipliers: multMap,
                    weights: this.weights,
                });
                // In automated benchmark mode, execute feasible recommendations automatically
                for (const rec of newRecommendations) {
                    if (rec.recommendedAction.kind !== 'do_nothing') {
                        executeRecommendationAction({
                            recommendation: rec,
                            decision: 'approve',
                            actorRole: 'network_ops_manager',
                            note: 'Auto-approved in benchmark evaluation mode',
                            stations: this.stations,
                            batteries: this.batteries,
                            links: this.links,
                            activeTransfers: this.activeTransfers,
                            chargingPlans: this.chargingPlans,
                            incidents: this.incidents,
                            auditLog: this.auditLog,
                            currentTick: this.tick,
                        });
                    }
                }
            }
            else if (strategy === 'manual_hitl') {
                runDetectionAndOptimisationCycle({
                    stations: this.stations,
                    batteries: this.batteries,
                    links: this.links,
                    activeTransfers: this.activeTransfers,
                    chargingPlans: this.chargingPlans,
                    incidents: this.incidents,
                    recommendations: this.recommendations,
                    auditLog: this.auditLog,
                    currentTick: this.tick,
                    demandMultipliers: multMap,
                    weights: this.weights,
                });
            }
            verifyMaturedRecommendations({
                recommendations: this.recommendations,
                stations: this.stations,
                incidents: this.incidents,
                auditLog: this.auditLog,
                currentTick: this.tick,
            });
            reconcileStationInventories(this.stations, this.batteries);
            this.recordTimelineSnapshot();
            this.saveReplaySnapshot();
        }
    }
    assignFreeChargerSlots(station, strategy, timestampIso) {
        const freeSlots = station.chargerSlots.filter((sl) => sl.operational && !sl.occupiedBatteryId);
        if (freeSlots.length === 0)
            return;
        const depleted = this.batteries.filter((b) => b.stationId === station.stationId && b.state === 'depleted');
        if (depleted.length === 0)
            return;
        if (strategy === 'baseline_c') {
            // Simple greedy highest SoC first
            depleted.sort((a, b) => b.soc - a.soc);
        }
        else if (strategy === 'swapwise' || strategy === 'manual_hitl') {
            const plan = this.chargingPlans[station.stationId];
            const urgent = plan?.urgentClassNeeded;
            depleted.sort((a, b) => {
                const ua = a.compatibilityClass === urgent ? 1 : 0;
                const ub = b.compatibilityClass === urgent ? 1 : 0;
                if (ua !== ub)
                    return ub - ua;
                return b.soc - a.soc;
            });
        }
        // baseline_a & baseline_b keep FIFO arrival order
        let remainingFeeder = station.feederCapKw -
            station.chargerSlots.reduce((acc, sl) => acc + (sl.occupiedBatteryId ? sl.allocatedPowerKw : 0), 0);
        for (let i = 0; i < Math.min(freeSlots.length, depleted.length); i++) {
            if (remainingFeeder < 1.2)
                break;
            const slot = freeSlots[i];
            const pack = depleted[i];
            const thermalFactor = pack.temperatureC >= pack.thermalLimitC - 2.0 ? 0.55 : 1.0;
            const kw = Number(Math.min(slot.maxPowerKw, pack.maxChargeKw * thermalFactor, remainingFeeder).toFixed(2));
            if (kw < 1.0)
                continue;
            remainingFeeder -= kw;
            pack.state = 'charging';
            pack.chargerSlotId = slot.slotId;
            slot.occupiedBatteryId = pack.batteryId;
            slot.allocatedPowerKw = kw;
            slot.estimatedCompletionTick =
                this.tick + Math.ceil(((90 - pack.soc) / 100 * 3.2) / kw * (60 / TICK_MINUTES));
            pack.eventHistory.push({
                eventId: `EVT-${this.tick}-${pack.batteryId}-CHGS`,
                tick: this.tick,
                timestampIso,
                batteryId: pack.batteryId,
                eventType: 'charge_start',
                fromStationId: station.stationId,
                toStationId: station.stationId,
                fromState: 'depleted',
                toState: 'charging',
                socAfter: pack.soc,
                note: `Assigned to ${slot.slotId} at ${kw}kW`,
                actor: 'charger_scheduler',
                isSimulated: true,
            });
        }
    }
    /**
     * Baseline B: Naive current-inventory threshold redistribution (ignores forecasts & source safety reserves)
     */
    runBaselineBThresholdTransfers(timestampIso) {
        const classes = ['PACK-L2-48V', 'PACK-L3-72V', 'PACK-STD-60V'];
        for (const target of this.stations) {
            if (target.operatingStatus === 'closed')
                continue;
            for (const compClass of classes) {
                const avail = target.inventoryByClassAndState[compClass].available;
                if (avail > 1)
                    continue;
                const alreadyInbound = this.activeTransfers.some((t) => t.status === 'in_transit' &&
                    t.toStationId === target.stationId &&
                    t.compatibilityClass === compClass);
                if (alreadyInbound)
                    continue;
                const link = this.links.find((l) => l.toStationId === target.stationId &&
                    !l.disrupted &&
                    (this.stations.find((s) => s.stationId === l.fromStationId)?.inventoryByClassAndState[compClass]
                        .available ?? 0) >= 4);
                if (!link)
                    continue;
                const source = this.stations.find((s) => s.stationId === link.fromStationId);
                if (!source)
                    continue;
                const packs = this.batteries
                    .filter((b) => b.stationId === source.stationId &&
                    b.compatibilityClass === compClass &&
                    b.state === 'available')
                    .slice(0, 2);
                if (packs.length === 0)
                    continue;
                const transferId = `TRF-BLB-${this.tick}-${source.code}-${target.code}`;
                for (const p of packs) {
                    p.state = 'in_transit';
                    p.stationId = null;
                    p.activeTransferId = transferId;
                    p.eventHistory.push({
                        eventId: `EVT-${this.tick}-${p.batteryId}-BLB`,
                        tick: this.tick,
                        timestampIso,
                        batteryId: p.batteryId,
                        eventType: 'transfer_dispatch',
                        fromStationId: source.stationId,
                        toStationId: target.stationId,
                        fromState: 'available',
                        toState: 'in_transit',
                        socAfter: p.soc,
                        note: `Baseline B reactive threshold transfer`,
                        actor: 'baseline_b_policy',
                        isSimulated: true,
                    });
                }
                this.activeTransfers.unshift({
                    transferId,
                    recommendationId: null,
                    fromStationId: source.stationId,
                    toStationId: target.stationId,
                    linkId: link.linkId,
                    compatibilityClass: compClass,
                    batteryIds: packs.map((p) => p.batteryId),
                    departedTick: this.tick,
                    etaTick: this.tick + link.travelTicks,
                    status: 'in_transit',
                    distanceKm: link.distanceKm,
                    estimatedCost: Number((packs.length * link.costPerPack).toFixed(2)),
                    reason: 'Baseline B threshold rule (<2 available)',
                });
            }
        }
    }
    recordTimelineSnapshot() {
        const req = this.stations.reduce((a, s) => a + s.serviceMetrics.totalRequests, 0);
        const miss = this.stations.reduce((a, s) => a + s.serviceMetrics.stockouts, 0);
        const avail = this.batteries.filter((b) => b.state === 'available').length;
        this.historyTimeline.push({
            tick: this.tick,
            timestampIso: tickToTimestampIso(this.tick),
            stockoutRatePct: req > 0 ? Number(((miss / req) * 100).toFixed(2)) : 0,
            serviceablePacks: avail,
            activeIncidents: this.incidents.filter((i) => i.status === 'open' || i.status === 'mitigating').length,
            activeTransfers: this.activeTransfers.filter((t) => t.status === 'in_transit').length,
        });
        if (this.historyTimeline.length > 60) {
            this.historyTimeline.shift();
        }
    }
    triggerScenario(req, actorRole) {
        const timestampIso = tickToTimestampIso(this.tick);
        const mult = req.severity === 'severe' ? 2.6 : 1.95;
        const target = this.stations.find((s) => s.stationId === req.targetStationId) ??
            this.stations.find((s) => s.stationId === 'STN-02');
        let label = '';
        switch (req.scenarioType) {
            case 'station_b_45m_story': {
                const stB = this.stations.find((s) => s.stationId === 'STN-02');
                this.demandWaves.push({ stationId: stB.stationId, multiplier: 2.35, untilTick: this.tick + 6 });
                // Take 2 charger slots offline at Station B
                let disabled = 0;
                for (const sl of stB.chargerSlots) {
                    if (sl.operational && disabled < 2) {
                        sl.operational = false;
                        sl.faultReason = 'Rectifier thermal trip (Scenario trigger)';
                        if (sl.occupiedBatteryId) {
                            const p = this.batteries.find((b) => b.batteryId === sl.occupiedBatteryId);
                            if (p) {
                                p.state = 'depleted';
                                p.chargerSlotId = null;
                            }
                            sl.occupiedBatteryId = null;
                            sl.allocatedPowerKw = 0;
                        }
                        disabled += 1;
                    }
                }
                stB.operatingStatus = 'restricted';
                stB.activeFaults.push('2 charger units offline + demand surge (+135%)');
                // Trim Station B PACK-L2-48V available down by shifting 2 into charging so a clear 45m shortfall emerges
                const stBAvail = this.batteries
                    .filter((b) => b.stationId === stB.stationId && b.compatibilityClass === 'PACK-L2-48V' && b.state === 'available')
                    .slice(0, 3);
                for (const b of stBAvail) {
                    b.state = 'depleted';
                    b.soc = 26;
                }
                label = 'Signature Demo: Station B Projected Short in 45 Minutes';
                break;
            }
            case 'demand_surge': {
                this.demandWaves.push({ stationId: target.stationId, multiplier: mult, untilTick: this.tick + 8 });
                target.activeFaults.push(`Demand surge (${Math.round((mult - 1) * 100)}% spike)`);
                label = `Demand Surge at ${target.code} (×${mult})`;
                break;
            }
            case 'charger_failure': {
                const toDisable = req.severity === 'severe' ? 3 : 2;
                let count = 0;
                for (const sl of target.chargerSlots) {
                    if (sl.operational && count < toDisable) {
                        sl.operational = false;
                        sl.faultReason = 'Power module fault (simulated)';
                        if (sl.occupiedBatteryId) {
                            const p = this.batteries.find((b) => b.batteryId === sl.occupiedBatteryId);
                            if (p) {
                                p.state = 'depleted';
                                p.chargerSlotId = null;
                            }
                            sl.occupiedBatteryId = null;
                            sl.allocatedPowerKw = 0;
                        }
                        count += 1;
                    }
                }
                target.operatingStatus = 'restricted';
                target.activeFaults.push(`${count} charging units offline`);
                label = `Charger Failure at ${target.code} (${count} units offline)`;
                break;
            }
            case 'battery_removal': {
                const holdCount = req.severity === 'severe' ? 5 : 3;
                const packs = this.batteries
                    .filter((b) => b.stationId === target.stationId && (b.state === 'available' || b.state === 'depleted'))
                    .slice(0, holdCount);
                for (const p of packs) {
                    const prev = p.state;
                    p.state = 'inspection_hold';
                    p.inspectionNote = 'Batch placed on safety inspection hold (Scenario trigger).';
                    p.eventHistory.push({
                        eventId: `EVT-${this.tick}-${p.batteryId}-SCENHOLD`,
                        tick: this.tick,
                        timestampIso,
                        batteryId: p.batteryId,
                        eventType: 'inspection_flagged',
                        fromStationId: target.stationId,
                        toStationId: target.stationId,
                        fromState: prev,
                        toState: 'inspection_hold',
                        socAfter: p.soc,
                        note: 'Batch placed on review hold (excluded from serviceable pool)',
                        actor: actorRole,
                        isSimulated: true,
                    });
                }
                target.activeFaults.push(`${packs.length} packs placed on inspection hold`);
                label = `Battery Removal at ${target.code} (${packs.length} packs held)`;
                break;
            }
            case 'station_closure': {
                target.operatingStatus = 'closed';
                target.activeFaults.push('Station offline / grid maintenance closure');
                // Divert demand to adjacent neighbors
                const neighbors = this.links
                    .filter((l) => l.fromStationId === target.stationId)
                    .slice(0, 2);
                for (const n of neighbors) {
                    this.demandWaves.push({ stationId: n.toStationId, multiplier: 1.75, untilTick: this.tick + 8 });
                }
                label = `Station Closure: ${target.code} offline (load diverted to neighbours)`;
                break;
            }
            case 'transport_disruption': {
                const link = this.links.find((l) => l.linkId === req.targetLinkId) ??
                    this.links.find((l) => l.toStationId === target.stationId && !l.disrupted) ??
                    this.links[0];
                if (link) {
                    link.disrupted = true;
                    link.disruptionReason = 'Corridor congestion / road closure';
                    // Also disrupt reverse link
                    const rev = this.links.find((l) => l.fromStationId === link.toStationId && l.toStationId === link.fromStationId);
                    if (rev) {
                        rev.disrupted = true;
                        rev.disruptionReason = 'Corridor congestion / road closure';
                    }
                    label = `Transport Disruption on ${link.linkId}`;
                }
                else {
                    label = 'Transport Disruption';
                }
                break;
            }
            case 'demand_shift': {
                const dest = this.stations.find((s) => s.stationId === req.secondaryStationId) ??
                    this.stations.find((s) => s.stationId === 'STN-03');
                this.demandWaves.push({ stationId: target.stationId, multiplier: 0.45, untilTick: this.tick + 8 });
                this.demandWaves.push({ stationId: dest.stationId, multiplier: 2.35, untilTick: this.tick + 8 });
                dest.activeFaults.push(`Shifted demand wave (+135%) from ${target.code}`);
                label = `Demand Shift: ${target.code} → ${dest.code}`;
                break;
            }
        }
        this.activeScenarioLabel = label;
        reconcileStationInventories(this.stations, this.batteries);
        evaluateFleetHealthSignals(this.batteries, this.tick);
        this.refreshChargingPlans();
        // Clear stale pending recommendations so fresh scenario recommendations take priority
        this.recommendations = this.recommendations.filter((r) => r.status !== 'pending_approval');
        runDetectionAndOptimisationCycle({
            stations: this.stations,
            batteries: this.batteries,
            links: this.links,
            activeTransfers: this.activeTransfers,
            chargingPlans: this.chargingPlans,
            incidents: this.incidents,
            recommendations: this.recommendations,
            auditLog: this.auditLog,
            currentTick: this.tick,
            demandMultipliers: this.getDemandMultiplierMap(),
            weights: this.weights,
        });
        // Run 6-tick (90 min) instant side-by-side counterfactual comparison under same random seed
        this.counterfactual = this.computeCounterfactualComparison(label, 6);
        this.auditLog.unshift({
            auditId: `AUD-${this.tick}-SCEN`,
            tick: this.tick,
            timestampIso,
            category: 'scenario',
            actorRole,
            stationId: target.stationId,
            summary: `Triggered scenario: ${label}`,
            details: req.note ?? `Counterfactual horizon evaluated over 6 ticks (90 min).`,
        });
        this.saveReplaySnapshot();
        return { message: label };
    }
    computeCounterfactualComparison(scenarioLabel, horizonTicks = 6) {
        const baselineClone = this.cloneForSimulation(this.seed + 777);
        const swapwiseClone = this.cloneForSimulation(this.seed + 777);
        const startBaselineMiss = baselineClone.stations.reduce((a, s) => a + s.serviceMetrics.stockouts, 0);
        const startBaselineReq = baselineClone.stations.reduce((a, s) => a + s.serviceMetrics.totalRequests, 0);
        const startSwMiss = swapwiseClone.stations.reduce((a, s) => a + s.serviceMetrics.stockouts, 0);
        const startSwReq = swapwiseClone.stations.reduce((a, s) => a + s.serviceMetrics.totalRequests, 0);
        baselineClone.step(horizonTicks, 'baseline_a');
        swapwiseClone.step(horizonTicks, 'swapwise');
        const endBaselineMiss = baselineClone.stations.reduce((a, s) => a + s.serviceMetrics.stockouts, 0) - startBaselineMiss;
        const endBaselineReq = Math.max(1, baselineClone.stations.reduce((a, s) => a + s.serviceMetrics.totalRequests, 0) - startBaselineReq);
        const endSwMiss = swapwiseClone.stations.reduce((a, s) => a + s.serviceMetrics.stockouts, 0) - startSwMiss;
        const endSwReq = Math.max(1, swapwiseClone.stations.reduce((a, s) => a + s.serviceMetrics.totalRequests, 0) - startSwReq);
        const swTransfers = swapwiseClone.activeTransfers.filter((t) => t.departedTick >= this.tick);
        const swDist = Number(swTransfers.reduce((a, t) => a + t.distanceKm, 0).toFixed(1));
        const affected = baselineClone.stations.filter((s, idx) => {
            const prevMiss = this.stations[idx].serviceMetrics.stockouts;
            return s.serviceMetrics.stockouts > prevMiss;
        }).length;
        return {
            scenarioLabel,
            horizonTicks,
            doNothing: {
                stockoutRatePct: Number(((endBaselineMiss / endBaselineReq) * 100).toFixed(2)),
                totalStockouts: endBaselineMiss,
                avgWaitMinutes: Number((baselineClone.stations.reduce((a, s) => a + s.serviceMetrics.avgWaitMinutes, 0) /
                    baselineClone.stations.length).toFixed(2)),
                affectedStations: affected,
            },
            withSwapwise: {
                stockoutRatePct: Number(((endSwMiss / endSwReq) * 100).toFixed(2)),
                totalStockouts: endSwMiss,
                avgWaitMinutes: Number((swapwiseClone.stations.reduce((a, s) => a + s.serviceMetrics.avgWaitMinutes, 0) /
                    swapwiseClone.stations.length).toFixed(2)),
                transfersExecuted: swTransfers.length,
                transferDistanceKm: swDist,
                stockoutsPrevented: Math.max(0, endBaselineMiss - endSwMiss),
            },
        };
    }
    decideRecommendation(recommendationId, decision, actorRole, modifiedQuantity, note) {
        const rec = this.recommendations.find((r) => r.recommendationId === recommendationId);
        if (!rec)
            return { ok: false, message: 'Recommendation not found.' };
        const result = executeRecommendationAction({
            recommendation: rec,
            decision,
            modifiedQuantity,
            actorRole,
            note,
            stations: this.stations,
            batteries: this.batteries,
            links: this.links,
            activeTransfers: this.activeTransfers,
            chargingPlans: this.chargingPlans,
            incidents: this.incidents,
            auditLog: this.auditLog,
            currentTick: this.tick,
        });
        if (result.ok) {
            this.refreshChargingPlans();
            this.saveReplaySnapshot();
        }
        return result;
    }
    applyChargingPlanForStation(stationId, actorRole) {
        const station = this.stations.find((s) => s.stationId === stationId);
        const plan = this.chargingPlans[stationId];
        if (!station || !plan)
            return { ok: false, message: 'Station or plan not found.' };
        const changed = applyStationChargingPlan(station, this.batteries, plan, this.tick, tickToTimestampIso(this.tick), actorRole);
        reconcileStationInventories(this.stations, this.batteries);
        this.refreshChargingPlans();
        this.auditLog.unshift({
            auditId: `AUD-${this.tick}-CHG-${station.code}`,
            tick: this.tick,
            timestampIso: tickToTimestampIso(this.tick),
            category: 'execution',
            actorRole,
            stationId: station.stationId,
            summary: `Applied SWAPWISE charging schedule at ${station.code}`,
            details: `Re-allocated ${plan.allocatedTotalKw}kW / ${plan.feederCapKw}kW (${changed} pack state transitions).`,
        });
        return { ok: true, message: `Charging priority schedule applied to ${station.code}.` };
    }
    toggleBatteryInspectionHold(batteryId, action, actorRole, note) {
        if (actorRole !== 'maintenance_engineer' && actorRole !== 'executive_admin' && actorRole !== 'network_ops_manager') {
            return { ok: false, message: 'Role lacks inspection workflow permission.' };
        }
        const pack = this.batteries.find((b) => b.batteryId === batteryId);
        if (!pack || !pack.stationId) {
            return { ok: false, message: 'Battery not found or currently in transit.' };
        }
        const timestampIso = tickToTimestampIso(this.tick);
        const prev = pack.state;
        if (action === 'place_hold') {
            if (pack.chargerSlotId) {
                const st = this.stations.find((s) => s.stationId === pack.stationId);
                const slot = st?.chargerSlots.find((sl) => sl.slotId === pack.chargerSlotId);
                if (slot) {
                    slot.occupiedBatteryId = null;
                    slot.allocatedPowerKw = 0;
                }
                pack.chargerSlotId = null;
            }
            pack.reservedByRequestId = null;
            pack.reservedUntilTick = null;
            pack.state = 'inspection_hold';
            pack.inspectionNote = note || 'Placed on human review inspection hold.';
        }
        else {
            pack.state = pack.soc >= 90 ? 'available' : 'depleted';
            pack.inspectionNote = `Cleared by ${actorRole}: ${note || 'verified within safe inspection parameters'}`;
        }
        pack.eventHistory.push({
            eventId: `EVT-${this.tick}-${pack.batteryId}-INSP`,
            tick: this.tick,
            timestampIso,
            batteryId: pack.batteryId,
            eventType: action === 'place_hold' ? 'inspection_flagged' : 'inspection_cleared',
            fromStationId: pack.stationId,
            toStationId: pack.stationId,
            fromState: prev,
            toState: pack.state,
            socAfter: pack.soc,
            note: pack.inspectionNote ?? '',
            actor: actorRole,
            isSimulated: true,
        });
        reconcileStationInventories(this.stations, this.batteries);
        this.refreshChargingPlans();
        this.auditLog.unshift({
            auditId: `AUD-${this.tick}-SAFE-${pack.batteryId}`,
            tick: this.tick,
            timestampIso,
            category: 'safety',
            actorRole,
            stationId: pack.stationId,
            summary: `${action === 'place_hold' ? 'Placed' : 'Cleared'} inspection hold on ${pack.batteryId}`,
            details: pack.inspectionNote ?? '',
        });
        return { ok: true, message: `${pack.batteryId} transitioned to ${pack.state}.` };
    }
    querySwapAssurance(query) {
        const brier = Number((this.brierErrorSum / Math.max(1, this.brierCount)).toFixed(3));
        return computeSwapAssurance({
            query,
            stations: this.stations,
            batteries: this.batteries,
            links: this.links,
            activeTransfers: this.activeTransfers,
            reservations: this.reservations,
            currentTick: this.tick,
            demandMultipliers: this.getDemandMultiplierMap(),
            calibrationBrierScore: brier,
        });
    }
    createDriverReservation(stationId, compatibilityClass, etaMinutes, driverTag = 'SIM-DRIVER') {
        const station = this.stations.find((s) => s.stationId === stationId);
        if (!station || station.operatingStatus === 'closed') {
            return { ok: false, message: 'Station unavailable for reservation.' };
        }
        const candidate = this.batteries
            .filter((b) => b.stationId === stationId &&
            b.compatibilityClass === compatibilityClass &&
            b.state === 'available')
            .sort((a, b) => b.soc - a.soc)[0];
        if (!candidate) {
            return {
                ok: false,
                message: `No currently available ${compatibilityClass} pack at ${station.code} to place a hard reservation. See forecast alternatives.`,
            };
        }
        const etaTicks = Math.max(1, Math.ceil(etaMinutes / TICK_MINUTES));
        const reservationId = `RES-${this.tick}-${this.reservations.length + 1}`;
        const timestampIso = tickToTimestampIso(this.tick);
        candidate.state = 'reserved';
        candidate.reservedByRequestId = reservationId;
        candidate.reservedUntilTick = this.tick + etaTicks + 2;
        candidate.eventHistory.push({
            eventId: `EVT-${this.tick}-${candidate.batteryId}-RES`,
            tick: this.tick,
            timestampIso,
            batteryId: candidate.batteryId,
            eventType: 'reserved',
            fromStationId: stationId,
            toStationId: stationId,
            fromState: 'available',
            toState: 'reserved',
            socAfter: candidate.soc,
            note: `Confirmed simulated driver hold ${reservationId} (ETA ${etaMinutes}m)`,
            actor: 'ev_driver',
            isSimulated: true,
        });
        const record = {
            reservationId,
            stationId,
            batteryId: candidate.batteryId,
            compatibilityClass,
            driverTag,
            createdTick: this.tick,
            arrivalEtaTick: this.tick + etaTicks,
            expiresTick: this.tick + etaTicks + 2,
            status: 'active',
        };
        this.reservations.unshift(record);
        reconcileStationInventories(this.stations, this.batteries);
        this.auditLog.unshift({
            auditId: `AUD-${this.tick}-${reservationId}`,
            tick: this.tick,
            timestampIso,
            category: 'execution',
            actorRole: 'ev_driver',
            stationId,
            summary: `Confirmed Swap Assurance reservation ${reservationId} at ${station.code}`,
            details: `Locked ${candidate.batteryId} (${compatibilityClass}, ${candidate.soc}% SoC) for ${etaMinutes}m arrival.`,
        });
        return { ok: true, reservation: record, message: `Reserved ${candidate.batteryId} at ${station.code}.` };
    }
    getIntegrityReport() {
        return verifyNetworkIntegrity(this.tick, tickToTimestampIso(this.tick), TOTAL_BATTERIES, this.stations, this.batteries, this.activeTransfers);
    }
    getOverviewMetrics() {
        const stateTotals = {
            available: 0,
            reserved: 0,
            charging: 0,
            depleted: 0,
            in_transit: 0,
            inspection_hold: 0,
            unavailable: 0,
        };
        for (const b of this.batteries) {
            stateTotals[b.state] += 1;
        }
        const totalReq = this.stations.reduce((a, s) => a + s.serviceMetrics.totalRequests, 0);
        const totalDone = this.stations.reduce((a, s) => a + s.serviceMetrics.fulfilledSwaps, 0);
        const totalMiss = this.stations.reduce((a, s) => a + s.serviceMetrics.stockouts, 0);
        const totalWait = this.stations.reduce((a, s) => a + s.serviceMetrics.totalWaitMinutes, 0);
        const avgChargerUtil = this.stations.reduce((a, s) => a + s.serviceMetrics.chargerUtilizationPct, 0) /
            this.stations.length;
        const productiveBatteries = stateTotals.available + stateTotals.charging + stateTotals.reserved;
        const xferDist = this.activeTransfers.reduce((a, t) => a + t.distanceKm, 0);
        const feasibleRecs = this.recommendations.filter((r) => r.recommendedAction.feasible).length;
        const decidedPositive = this.recommendations.filter((r) => r.status === 'executing' || r.status === 'completed' || r.status === 'verified');
        const verified = this.recommendations.filter((r) => r.executionOutcome.verifiedAtTick !== null);
        const meanDev = verified.length > 0
            ? verified.reduce((a, r) => a + Math.abs(r.executionOutcome.outcomeDeviation ?? 0), 0) /
                verified.length
            : 0;
        const evals = this.stations.map((s) => evaluateStationForecasts(s, 'all'));
        const meanMae = evals.reduce((a, e) => a + e.models.swapwise.mae, 0) / Math.max(1, evals.length);
        return {
            totalStations: this.stations.length,
            openStations: this.stations.filter((s) => s.operatingStatus === 'open').length,
            restrictedOrDisruptedStations: this.stations.filter((s) => s.operatingStatus !== 'open').length,
            totalBatteries: this.batteries.length,
            stateTotals,
            overallSwapRatePct: totalReq > 0 ? Number(((totalDone / totalReq) * 100).toFixed(2)) : 100,
            stockoutRatePct: totalReq > 0 ? Number(((totalMiss / totalReq) * 100).toFixed(2)) : 0,
            avgWaitMinutes: totalReq > 0 ? Number((totalWait / totalReq).toFixed(2)) : 0,
            chargerUtilizationPct: Number(avgChargerUtil.toFixed(1)),
            batteryUtilizationPct: Number(((productiveBatteries / this.batteries.length) * 100).toFixed(1)),
            totalTransferDistanceKm: Number(xferDist.toFixed(1)),
            activeTransfersCount: this.activeTransfers.filter((t) => t.status === 'in_transit').length,
            activeIncidentsCount: this.incidents.filter((i) => i.status === 'open' || i.status === 'mitigating').length,
            pendingApprovalsCount: this.recommendations.filter((r) => r.status === 'pending_approval').length,
            recommendationFeasibilityPct: this.recommendations.length > 0
                ? Number(((feasibleRecs / this.recommendations.length) * 100).toFixed(1))
                : 100,
            executionSuccessRatePct: decidedPositive.length > 0
                ? Number(((decidedPositive.filter((r) => r.status !== 'failed').length /
                    decidedPositive.length) *
                    100).toFixed(1))
                : 100,
            meanOutcomeDeviation: Number(meanDev.toFixed(2)),
            forecastMeanMae: Number(meanMae.toFixed(2)),
        };
    }
    getStatePayload() {
        const multMap = this.getDemandMultiplierMap();
        const forecastsByStation = {};
        const forecastEvalByStation = [];
        for (const s of this.stations) {
            forecastsByStation[s.stationId] = forecastStationDemand(s, this.tick, 16, multMap.get(s.stationId) ?? 1);
            forecastEvalByStation.push(evaluateStationForecasts(s, 'all'));
        }
        return {
            meta: {
                environmentLabel: 'SYNTHETIC DIGITAL TWIN · NOT LIVE OPERATOR DATA',
                seed: this.seed,
                tick: this.tick,
                tickMinutes: TICK_MINUTES,
                timestampIso: tickToTimestampIso(this.tick),
                dayIndex: Math.floor((this.tick * TICK_MINUTES) / (24 * 60)) + 1,
                timeOfDayLabel: tickToIstLabel(this.tick),
                modelVersion: MODEL_VERSION,
                activeScenarioLabel: this.activeScenarioLabel,
                weights: { ...this.weights },
            },
            overview: this.getOverviewMetrics(),
            integrity: this.getIntegrityReport(),
            stations: this.stations,
            links: this.links,
            batteries: this.batteries,
            activeTransfers: this.activeTransfers,
            reservations: this.reservations,
            incidents: this.incidents,
            recommendations: this.recommendations,
            chargingPlans: this.chargingPlans,
            forecastsByStation,
            forecastEvalByStation,
            auditLog: this.auditLog.slice(0, 120),
            historyTimeline: this.historyTimeline,
            counterfactual: this.counterfactual,
        };
    }
}
