import { degradationRiskFactor } from './batteryHealth.js';
import { forecastClassDemandOverWindow } from './demandForecast.js';
import { TICK_MINUTES } from './syntheticCity.js';
function estimateMinutesTo90(soc, allocatedKw) {
    if (soc >= 90)
        return 0;
    const kw = Math.max(0.5, allocatedKw);
    const kwhRemaining = ((90 - soc) / 100) * 3.2;
    return Math.max(1, Math.round((kwhRemaining / kw) * 60));
}
/**
 * Computes SWAPWISE's constraint-aware priority charging schedule for a station
 * and compares it side-by-side against a simple FIFO / equal-power baseline.
 */
export function computeStationChargingPlan(params) {
    const { station, batteries, currentTick, demandMultiplier, weights } = params;
    const classes = ['PACK-L2-48V', 'PACK-L3-72V', 'PACK-STD-60V'];
    // Identify urgency per compatibility class over next 90 minutes (6 ticks)
    const classUrgency = {
        'PACK-L2-48V': 0,
        'PACK-L3-72V': 0,
        'PACK-STD-60V': 0,
    };
    let urgentClassNeeded = null;
    let maxDeficit = 0;
    for (const c of classes) {
        const avail = station.inventoryByClassAndState[c].available;
        const minRes = station.minReserveByClass[c];
        const demand = forecastClassDemandOverWindow(station, c, currentTick, currentTick + 6, demandMultiplier).mean;
        const deficit = Math.max(0, demand + minRes - avail);
        classUrgency[c] = Number((1 + deficit * 1.4).toFixed(2));
        if (deficit > maxDeficit) {
            maxDeficit = deficit;
            urgentClassNeeded = c;
        }
    }
    // Eligible packs at this station (currently charging or depleted; NEVER inspection_hold / unavailable)
    const stationPacks = batteries.filter((b) => b.stationId === station.stationId &&
        (b.state === 'charging' || b.state === 'depleted'));
    // Score each pack transparently
    const scored = stationPacks.map((pack, idx) => {
        const urgency = classUrgency[pack.compatibilityClass];
        const closenessTo90 = Math.max(0.2, pack.soc / 100);
        const degPenalty = degradationRiskFactor(pack) * (weights.deltaDegradation / 10);
        const priorityScore = Number((urgency * 25 + closenessTo90 * 18 - degPenalty * 4).toFixed(2));
        pack.chargePriorityScore = priorityScore;
        return { pack, fifoIdx: idx + 1, priorityScore };
    });
    const sortedBySwapwise = [...scored].sort((a, b) => b.priorityScore - a.priorityScore);
    const operationalSlots = station.chargerSlots.filter((sl) => sl.operational);
    // Allocate power greedily to top priority packs respecting feeder cap, slot cap, pack cap, and thermal limit
    let remainingFeederKw = station.feederCapKw;
    const slotsPlan = [];
    let swapwiseMinutesSum = 0;
    let baselineMinutesSum = 0;
    let swapwiseCount = 0;
    let baselineCount = 0;
    // Compute baseline FIFO minutes for comparison
    const fifoSlotsCount = operationalSlots.length;
    const equalShareKw = fifoSlotsCount > 0 ? station.feederCapKw / fifoSlotsCount : 0;
    for (let i = 0; i < Math.min(fifoSlotsCount, scored.length); i++) {
        const slot = operationalSlots[i];
        const p = scored[i].pack;
        const baseKw = Math.min(slot.maxPowerKw, p.maxChargeKw, equalShareKw);
        baselineMinutesSum += estimateMinutesTo90(p.soc, baseKw);
        baselineCount += 1;
    }
    for (let i = 0; i < station.chargerSlots.length; i++) {
        const slot = station.chargerSlots[i];
        if (!slot.operational) {
            slotsPlan.push({
                slotId: slot.slotId,
                batteryId: null,
                compatibilityClass: null,
                currentSoc: 0,
                sohEstimate: 0,
                temperatureC: 0,
                baselineOrder: 0,
                swapwisePriorityOrder: 0,
                allocatedKw: 0,
                packMaxKw: 0,
                thermalDerated: false,
                estimatedMinutesTo90: 0,
                rationale: `Slot offline (${slot.faultReason ?? 'equipment fault'}) — excluded by interlock.`,
            });
            continue;
        }
        const opIdx = operationalSlots.findIndex((o) => o.slotId === slot.slotId);
        const candidate = sortedBySwapwise[opIdx];
        if (!candidate) {
            slotsPlan.push({
                slotId: slot.slotId,
                batteryId: null,
                compatibilityClass: null,
                currentSoc: 0,
                sohEstimate: 0,
                temperatureC: 0,
                baselineOrder: 0,
                swapwisePriorityOrder: 0,
                allocatedKw: 0,
                packMaxKw: 0,
                thermalDerated: false,
                estimatedMinutesTo90: 0,
                rationale: 'Idle slot awaiting depleted battery return.',
            });
            continue;
        }
        const { pack, fifoIdx, priorityScore } = candidate;
        const thermalDerated = pack.temperatureC >= pack.thermalLimitC - 2.0;
        const packHardCap = thermalDerated ? pack.maxChargeKw * 0.55 : pack.maxChargeKw;
        const desiredKw = Math.min(slot.maxPowerKw, packHardCap, remainingFeederKw);
        const allocatedKw = Number(Math.max(0, desiredKw).toFixed(2));
        remainingFeederKw = Math.max(0, remainingFeederKw - allocatedKw);
        const etaMin = estimateMinutesTo90(pack.soc, allocatedKw);
        swapwiseMinutesSum += etaMin;
        swapwiseCount += 1;
        const rationaleParts = [
            `Priority #${opIdx + 1} (score ${priorityScore})`,
            urgentClassNeeded === pack.compatibilityClass
                ? `Matches urgent deficit class ${pack.compatibilityClass}`
                : `Class ${pack.compatibilityClass} buffer`,
        ];
        if (thermalDerated) {
            rationaleParts.push(`Thermal derated to ${allocatedKw}kW (temp ${pack.temperatureC.toFixed(1)}°C near ${pack.thermalLimitC}°C cap)`);
        }
        slotsPlan.push({
            slotId: slot.slotId,
            batteryId: pack.batteryId,
            compatibilityClass: pack.compatibilityClass,
            currentSoc: pack.soc,
            sohEstimate: pack.sohEstimate,
            temperatureC: pack.temperatureC,
            baselineOrder: fifoIdx,
            swapwisePriorityOrder: opIdx + 1,
            allocatedKw,
            packMaxKw: pack.maxChargeKw,
            thermalDerated,
            estimatedMinutesTo90: etaMin,
            rationale: rationaleParts.join(' · '),
        });
    }
    const allocatedTotalKw = Number(slotsPlan.reduce((acc, s) => acc + s.allocatedKw, 0).toFixed(2));
    return {
        stationId: station.stationId,
        feederCapKw: station.feederCapKw,
        allocatedTotalKw,
        activeSlotsCount: operationalSlots.length,
        totalSlotsCount: station.chargerSlots.length,
        baselineAvgMinutesToReady: baselineCount > 0 ? Math.round(baselineMinutesSum / baselineCount) : 0,
        swapwiseAvgMinutesToReady: swapwiseCount > 0 ? Math.round(swapwiseMinutesSum / swapwiseCount) : 0,
        urgentClassNeeded,
        slots: slotsPlan,
        constraintsVerified: [
            `Feeder power cap respected (${allocatedTotalKw} / ${station.feederCapKw} kW)`,
            `Pack-specific C-rate & thermal interlocks checked on ${stationPacks.length} eligible packs`,
            `Excluded inspection_hold & unavailable packs from charging dispatch`,
        ],
    };
}
/**
 * Applies a computed priority charging plan to the station's physical charger slots & packs.
 */
export function applyStationChargingPlan(station, batteries, plan, currentTick, timestampIso, actor) {
    const packMap = new Map(batteries.map((b) => [b.batteryId, b]));
    const plannedBatteryIds = new Set(plan.slots.map((s) => s.batteryId).filter((id) => Boolean(id)));
    // Release slots for packs being rotated out in favor of urgent packs
    for (const slot of station.chargerSlots) {
        if (slot.occupiedBatteryId && !plannedBatteryIds.has(slot.occupiedBatteryId)) {
            const oldPack = packMap.get(slot.occupiedBatteryId);
            if (oldPack && oldPack.state === 'charging') {
                oldPack.state = 'depleted';
                oldPack.chargerSlotId = null;
                oldPack.eventHistory.push({
                    eventId: `EVT-${currentTick}-${oldPack.batteryId}-PREEMPT`,
                    tick: currentTick,
                    timestampIso,
                    batteryId: oldPack.batteryId,
                    eventType: 'charge_progress',
                    fromStationId: station.stationId,
                    toStationId: station.stationId,
                    fromState: 'charging',
                    toState: 'depleted',
                    socAfter: oldPack.soc,
                    note: `Paused charging at ${oldPack.soc}% SoC to prioritize urgent pack class`,
                    actor,
                    isSimulated: true,
                });
            }
            slot.occupiedBatteryId = null;
            slot.allocatedPowerKw = 0;
            slot.estimatedCompletionTick = null;
        }
    }
    let reassigned = 0;
    for (const sp of plan.slots) {
        const slot = station.chargerSlots.find((sl) => sl.slotId === sp.slotId);
        if (!slot || !slot.operational || !sp.batteryId)
            continue;
        const pack = packMap.get(sp.batteryId);
        if (!pack || pack.stationId !== station.stationId)
            continue;
        if (pack.state === 'inspection_hold' || pack.state === 'unavailable')
            continue;
        // Clear old slot pointer if moving slots
        if (pack.chargerSlotId && pack.chargerSlotId !== slot.slotId) {
            const oldSlot = station.chargerSlots.find((sl) => sl.slotId === pack.chargerSlotId);
            if (oldSlot && oldSlot.occupiedBatteryId === pack.batteryId) {
                oldSlot.occupiedBatteryId = null;
                oldSlot.allocatedPowerKw = 0;
                oldSlot.estimatedCompletionTick = null;
            }
        }
        const prevState = pack.state;
        pack.state = 'charging';
        pack.chargerSlotId = slot.slotId;
        slot.occupiedBatteryId = pack.batteryId;
        slot.allocatedPowerKw = sp.allocatedKw;
        slot.estimatedCompletionTick = currentTick + Math.ceil(sp.estimatedMinutesTo90 / TICK_MINUTES);
        if (prevState !== 'charging') {
            reassigned += 1;
            pack.eventHistory.push({
                eventId: `EVT-${currentTick}-${pack.batteryId}-CHGP`,
                tick: currentTick,
                timestampIso,
                batteryId: pack.batteryId,
                eventType: 'charge_start',
                fromStationId: station.stationId,
                toStationId: station.stationId,
                fromState: prevState,
                toState: 'charging',
                socAfter: pack.soc,
                note: `Prioritised on ${slot.slotId} at ${sp.allocatedKw}kW (${sp.rationale})`,
                actor,
                isSimulated: true,
            });
        }
    }
    return reassigned;
}
