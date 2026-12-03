import { solveAllocationForShortage } from './allocationSolver.js';
import { applyStationChargingPlan } from './chargingScheduler.js';
import { forecastClassDemandOverWindow } from './demandForecast.js';
import { reconcileStationInventories } from './integrity.js';
import { TICK_MINUTES, tickToTimestampIso } from './syntheticCity.js';
export const MODEL_VERSION = 'swapwise-opt-v2.4-synthetic';
export const RULE_VERSION = 'hard-constraints-v1.3';
/**
 * Closed-Loop Network Orchestrator:
 *   Detect -> Predict -> Optimise -> Approve -> Execute -> Verify -> Learn
 */
export function runDetectionAndOptimisationCycle(params) {
    const { stations, batteries, links, activeTransfers, chargingPlans, incidents, recommendations, auditLog, currentTick, demandMultipliers, weights, } = params;
    const timestampIso = tickToTimestampIso(currentTick);
    const classes = ['PACK-L2-48V', 'PACK-L3-72V', 'PACK-STD-60V'];
    const horizonTicks = 4; // 60 minutes (Station B projected short in ~45-60 mins)
    const newIncidents = [];
    const newRecommendations = [];
    for (const station of stations) {
        if (station.operatingStatus === 'closed')
            continue;
        for (const compClass of classes) {
            // Skip if an active incident / pending / executing recommendation already covers this (station, class)
            const existingActive = recommendations.find((r) => r.stationId === station.stationId &&
                r.compatibilityClass === compClass &&
                (r.status === 'pending_approval' || r.status === 'approved' || r.status === 'executing'));
            if (existingActive)
                continue;
            const currentAvail = station.inventoryByClassAndState[compClass].available;
            const incomingTransferPacks = activeTransfers
                .filter((t) => t.status === 'in_transit' &&
                t.toStationId === station.stationId &&
                t.compatibilityClass === compClass &&
                t.etaTick <= currentTick + horizonTicks)
                .reduce((acc, t) => acc + t.batteryIds.length, 0);
            const chargingPlan = chargingPlans[station.stationId];
            const expectedChargeCompletions = chargingPlan
                ? chargingPlan.slots.filter((sl) => sl.batteryId &&
                    sl.compatibilityClass === compClass &&
                    sl.estimatedMinutesTo90 <= horizonTicks * TICK_MINUTES).length
                : 0;
            const multiplier = demandMultipliers.get(station.stationId) ?? 1;
            const forecast = forecastClassDemandOverWindow(station, compClass, currentTick, currentTick + horizonTicks, multiplier);
            const minReserve = station.minReserveByClass[compClass];
            const projectedSupply = currentAvail + incomingTransferPacks + expectedChargeCompletions;
            const netBalance = projectedSupply - forecast.mean;
            const hasDisruption = multiplier > 1.2 || station.operatingStatus !== 'open' || forecast.surgeDetected;
            const triggerLimit = hasDisruption ? 0.9 : 0.15;
            // Trigger detection only when actual projected shortfall or disruption-induced deficit risk exists
            if (netBalance >= triggerLimit)
                continue;
            const projectedShortage = Math.max(1, Math.ceil(forecast.mean + Math.max(0, minReserve - 1) - projectedSupply));
            const factors = [];
            if (multiplier > 1.2 || forecast.surgeDetected) {
                factors.push(`Demand surge detected (${forecast.mean.toFixed(1)} ± ${forecast.std.toFixed(1)} ${compClass} swaps expected in ${horizonTicks * TICK_MINUTES}m)`);
            }
            else {
                factors.push(`Peak interval demand (${forecast.mean.toFixed(1)} swaps expected vs ${currentAvail} current serviceable)`);
            }
            const offlineSlots = station.chargerSlots.filter((s) => !s.operational).length;
            if (offlineSlots > 0) {
                factors.push(`${offlineSlots} charger unit(s) offline limiting local replenishment`);
            }
            const heldCount = station.inventoryByClassAndState[compClass].inspection_hold;
            if (heldCount > 0) {
                factors.push(`${heldCount} ${compClass} pack(s) held for review (excluded from allocation)`);
            }
            const solution = solveAllocationForShortage({
                targetStation: station,
                compatibilityClass: compClass,
                predictedShortagePacks: projectedShortage,
                horizonTicks,
                stations,
                batteries,
                links,
                chargingPlan,
                currentTick,
                demandMultipliers,
                weights,
            });
            const severity = netBalance < -1.5 || projectedShortage >= 4
                ? 'critical'
                : netBalance < 0.2
                    ? 'high'
                    : 'medium';
            const incidentId = `INC-${currentTick}-${station.code}-${compClass.slice(5, 7)}`;
            const recId = `REC-${currentTick}-${station.code}-${compClass.slice(5, 7)}`;
            const incident = {
                incidentId,
                stationId: station.stationId,
                compatibilityClass: compClass,
                title: `${station.code} projected ${compClass} shortage in ~${horizonTicks * TICK_MINUTES} min`,
                severity,
                status: 'open',
                detectedTick: currentTick,
                horizonMinutes: horizonTicks * TICK_MINUTES,
                ownerRole: 'network_ops_manager',
                factors,
                predictedImpactPacks: projectedShortage,
                recommendationId: recId,
                timeline: [
                    {
                        tick: currentTick,
                        timestampIso,
                        message: `Risk detected: ${projectedShortage} pack shortfall projected (${factors[0]}).`,
                        actor: 'swapwise_detector',
                    },
                    {
                        tick: currentTick,
                        timestampIso,
                        message: `Generated constrained recommendation: ${solution.bestFeasible.title}.`,
                        actor: 'swapwise_optimiser',
                    },
                ],
            };
            const confScore = Number(Math.max(0.55, Math.min(0.94, 0.88 - (forecast.std / Math.max(1, forecast.mean + 2)) * 0.22)).toFixed(2));
            const predictedPostServiceable = Math.max(0, Math.round(projectedSupply + solution.bestFeasible.projectedStockoutsAvoided - forecast.mean));
            const rec = {
                recommendationId: recId,
                incidentId,
                stationId: station.stationId,
                compatibilityClass: compClass,
                stage: 'approve',
                status: 'pending_approval',
                severity,
                horizonMinutes: horizonTicks * TICK_MINUTES,
                riskSummary: `${station.name} faces a projected deficit of ${projectedShortage} ${compClass} pack(s) over the next ${horizonTicks * TICK_MINUTES} min.`,
                contributingFactors: factors,
                predictedShortagePacks: projectedShortage,
                recommendedAction: solution.bestFeasible,
                rejectedAlternatives: solution.rejectedAlternatives,
                allCandidates: solution.allCandidates,
                provenance: {
                    inputTimestampIso: timestampIso,
                    tickGenerated: currentTick,
                    modelVersion: MODEL_VERSION,
                    ruleVersion: RULE_VERSION,
                    weightsSnapshot: { ...weights },
                    constraintsApplied: [
                        'compatibility_match',
                        'serviceability_status',
                        'source_reserve_floor',
                        'route_and_transport_capacity',
                        'charger_and_pack_limits',
                        'inspection_hold_exclusion',
                    ],
                    confidenceScore: confScore,
                    confidenceBand: confScore >= 0.8 ? 'high' : confScore >= 0.65 ? 'moderate' : 'low',
                    approverRole: null,
                    approverNote: null,
                    decidedAtTick: null,
                },
                linkedTransferId: null,
                executionOutcome: {
                    verifiedAtTick: null,
                    predictedPostServiceable,
                    actualPostServiceable: null,
                    predictedStockoutsAfter: Math.max(0, projectedShortage - solution.bestFeasible.projectedStockoutsAvoided),
                    actualStockoutsAfter: null,
                    outcomeDeviation: null,
                    verdict: 'pending',
                    learningNote: null,
                },
            };
            incidents.unshift(incident);
            recommendations.unshift(rec);
            newIncidents.push(incident);
            newRecommendations.push(rec);
            auditLog.unshift({
                auditId: `AUD-${currentTick}-${recId}`,
                tick: currentTick,
                timestampIso,
                category: 'recommendation',
                actorRole: 'system_engine',
                stationId: station.stationId,
                summary: `Recommendation ${recId} awaiting approval for ${station.code}`,
                details: `${solution.bestFeasible.title} (Objective cost: ${solution.bestFeasible.objectiveCostBreakdown.totalObjectiveCost})`,
                provenanceRef: recId,
            });
        }
    }
    // Cap incident & rec history to keep state fast
    if (incidents.length > 60)
        incidents.length = 60;
    if (recommendations.length > 60)
        recommendations.length = 60;
    return { newIncidents, newRecommendations };
}
/**
 * Executes an approved or modified recommendation against live twin state.
 */
export function executeRecommendationAction(params) {
    const { recommendation, decision, modifiedQuantity, actorRole, note, stations, batteries, links, activeTransfers, chargingPlans, incidents, auditLog, currentTick, } = params;
    const timestampIso = tickToTimestampIso(currentTick);
    const incident = incidents.find((i) => i.incidentId === recommendation.incidentId);
    if (decision === 'reject') {
        recommendation.status = 'rejected';
        recommendation.stage = 'verify';
        recommendation.provenance.approverRole = actorRole;
        recommendation.provenance.approverNote = note ?? 'Rejected by operator.';
        recommendation.provenance.decidedAtTick = currentTick;
        recommendation.executionOutcome.verdict = 'rejected_by_operator';
        recommendation.executionOutcome.learningNote =
            'Operator rejected intervention; tracking counterfactual baseline outcome.';
        if (incident) {
            incident.status = 'unmitigated';
            incident.timeline.push({
                tick: currentTick,
                timestampIso,
                message: `Recommendation rejected by ${actorRole}: ${note ?? 'no note'}`,
                actor: actorRole,
            });
        }
        auditLog.unshift({
            auditId: `AUD-${currentTick}-REJ-${recommendation.recommendationId}`,
            tick: currentTick,
            timestampIso,
            category: 'approval',
            actorRole,
            stationId: recommendation.stationId,
            summary: `Rejected ${recommendation.recommendationId}`,
            details: note ?? 'Operator opted not to intervene.',
            provenanceRef: recommendation.recommendationId,
        });
        return { ok: true, message: 'Recommendation rejected.' };
    }
    const action = recommendation.recommendedAction;
    const qtyToUse = decision === 'modify' && modifiedQuantity !== undefined
        ? Math.max(1, Math.round(modifiedQuantity))
        : action.quantity;
    // Validate hard constraints right before execution!
    if (action.kind === 'transfer' || action.kind === 'combined_recovery') {
        const sourceStation = stations.find((s) => s.stationId === action.sourceStationId);
        const targetStation = stations.find((s) => s.stationId === action.targetStationId);
        const link = links.find((l) => l.fromStationId === action.sourceStationId && l.toStationId === action.targetStationId);
        if (!sourceStation || !targetStation || !link || link.disrupted) {
            recommendation.status = 'failed';
            return { ok: false, message: 'Hard constraint guard: source, target, or route unavailable.' };
        }
        const availableSourcePacks = batteries
            .filter((b) => b.stationId === sourceStation.stationId &&
            b.compatibilityClass === recommendation.compatibilityClass &&
            b.state === 'available')
            .sort((a, b) => b.sohEstimate - a.sohEstimate);
        const minRes = sourceStation.minReserveByClass[recommendation.compatibilityClass];
        if (availableSourcePacks.length - qtyToUse < minRes) {
            return {
                ok: false,
                message: `Hard constraint violation: ${sourceStation.code} would drop below minimum safety reserve (${minRes} packs).`,
            };
        }
        if (qtyToUse > link.maxPacksPerDispatch) {
            return {
                ok: false,
                message: `Hard constraint violation: quantity ${qtyToUse} exceeds link transport cap (${link.maxPacksPerDispatch}).`,
            };
        }
        const selectedPacks = availableSourcePacks.slice(0, qtyToUse);
        const transferId = `TRF-${currentTick}-${sourceStation.code}-${targetStation.code}`;
        const etaTick = currentTick + link.travelTicks;
        for (const pack of selectedPacks) {
            pack.state = 'in_transit';
            pack.stationId = null;
            pack.activeTransferId = transferId;
            pack.eventHistory.push({
                eventId: `EVT-${currentTick}-${pack.batteryId}-XOUT`,
                tick: currentTick,
                timestampIso,
                batteryId: pack.batteryId,
                eventType: 'transfer_dispatch',
                fromStationId: sourceStation.stationId,
                toStationId: targetStation.stationId,
                fromState: 'available',
                toState: 'in_transit',
                socAfter: pack.soc,
                note: `Dispatched under ${recommendation.recommendationId} via ${link.linkId} (ETA ${link.travelMinutes}m)`,
                actor: actorRole,
                isSimulated: true,
            });
        }
        activeTransfers.unshift({
            transferId,
            recommendationId: recommendation.recommendationId,
            fromStationId: sourceStation.stationId,
            toStationId: targetStation.stationId,
            linkId: link.linkId,
            compatibilityClass: recommendation.compatibilityClass,
            batteryIds: selectedPacks.map((p) => p.batteryId),
            departedTick: currentTick,
            etaTick,
            status: 'in_transit',
            distanceKm: link.distanceKm,
            estimatedCost: Number((qtyToUse * link.costPerPack).toFixed(2)),
            reason: action.title,
        });
        recommendation.linkedTransferId = transferId;
        if (action.kind === 'combined_recovery' && chargingPlans[targetStation.stationId]) {
            applyStationChargingPlan(targetStation, batteries, chargingPlans[targetStation.stationId], currentTick, timestampIso, actorRole);
        }
        reconcileStationInventories(stations, batteries);
    }
    else if (action.kind === 'charging_reprioritisation') {
        const targetStation = stations.find((s) => s.stationId === action.targetStationId);
        const plan = targetStation ? chargingPlans[targetStation.stationId] : undefined;
        if (targetStation && plan) {
            applyStationChargingPlan(targetStation, batteries, plan, currentTick, timestampIso, actorRole);
            reconcileStationInventories(stations, batteries);
        }
    }
    recommendation.status = action.kind === 'transfer' || action.kind === 'combined_recovery' ? 'executing' : 'completed';
    recommendation.stage = 'execute';
    recommendation.recommendedAction.quantity = qtyToUse;
    recommendation.provenance.approverRole = actorRole;
    recommendation.provenance.approverNote =
        note ?? (decision === 'modify' ? `Modified quantity to ${qtyToUse}` : 'Approved for execution');
    recommendation.provenance.decidedAtTick = currentTick;
    if (incident) {
        incident.status = 'mitigating';
        incident.timeline.push({
            tick: currentTick,
            timestampIso,
            message: `${decision === 'modify' ? 'Modified & approved' : 'Approved'} by ${actorRole} (qty=${qtyToUse}). Execution started.`,
            actor: actorRole,
        });
    }
    auditLog.unshift({
        auditId: `AUD-${currentTick}-EXE-${recommendation.recommendationId}`,
        tick: currentTick,
        timestampIso,
        category: 'execution',
        actorRole,
        stationId: recommendation.stationId,
        summary: `Executed ${recommendation.recommendationId}: ${action.kind} (qty=${qtyToUse})`,
        details: `${action.title} · Provenance ${recommendation.provenance.modelVersion}`,
        provenanceRef: recommendation.recommendationId,
    });
    return { ok: true, message: `Recommendation executed (${action.kind}, qty=${qtyToUse}).` };
}
/**
 * Verifies post-intervention outcomes once the recommendation's evaluation window matures,
 * recording predicted vs actual inventory & outcome deviation for closed-loop learning.
 */
export function verifyMaturedRecommendations(params) {
    const { recommendations, stations, incidents, auditLog, currentTick } = params;
    const timestampIso = tickToTimestampIso(currentTick);
    for (const rec of recommendations) {
        if (rec.executionOutcome.verifiedAtTick !== null)
            continue;
        if (rec.status !== 'completed' && rec.status !== 'executing')
            continue;
        const horizonTicks = Math.max(2, Math.round(rec.horizonMinutes / TICK_MINUTES));
        const decidedTick = rec.provenance.decidedAtTick ?? rec.provenance.tickGenerated;
        if (currentTick < decidedTick + horizonTicks)
            continue;
        const station = stations.find((s) => s.stationId === rec.stationId);
        if (!station)
            continue;
        const actualServiceable = station.inventoryByClassAndState[rec.compatibilityClass].available;
        const recentIntervals = station.demandHistory.filter((d) => d.tick >= decidedTick && d.tick <= currentTick);
        const actualStockouts = recentIntervals.reduce((acc, d) => acc + d.stockouts, 0);
        const deviation = actualServiceable - rec.executionOutcome.predictedPostServiceable;
        const verdict = actualStockouts <= rec.executionOutcome.predictedStockoutsAfter && deviation >= 0
            ? 'outperformed'
            : Math.abs(deviation) <= 1 && actualStockouts <= rec.executionOutcome.predictedStockoutsAfter + 1
                ? 'on_target'
                : 'underperformed';
        rec.executionOutcome = {
            ...rec.executionOutcome,
            verifiedAtTick: currentTick,
            actualPostServiceable: actualServiceable,
            actualStockoutsAfter: actualStockouts,
            outcomeDeviation: deviation,
            verdict,
            learningNote: verdict === 'underperformed'
                ? `Actual serviceable (${actualServiceable}) trailed forecast (${rec.executionOutcome.predictedPostServiceable}); adjust surge persistence decay.`
                : `Outcome verified (${actualServiceable} serviceable vs ${rec.executionOutcome.predictedPostServiceable} predicted, ${actualStockouts} stockouts).`,
        };
        rec.status = 'verified';
        rec.stage = 'learn';
        const inc = incidents.find((i) => i.incidentId === rec.incidentId);
        if (inc) {
            inc.status = actualStockouts === 0 ? 'resolved' : 'unmitigated';
            inc.timeline.push({
                tick: currentTick,
                timestampIso,
                message: `Verified outcome (${verdict}): ${actualServiceable} serviceable packs, ${actualStockouts} stockouts (deviation ${deviation >= 0 ? '+' : ''}${deviation}).`,
                actor: 'swapwise_verifier',
            });
        }
        auditLog.unshift({
            auditId: `AUD-${currentTick}-VER-${rec.recommendationId}`,
            tick: currentTick,
            timestampIso,
            category: 'verification',
            actorRole: 'system_engine',
            stationId: rec.stationId,
            summary: `Verified ${rec.recommendationId}: ${verdict.toUpperCase()}`,
            details: `Predicted serviceable ${rec.executionOutcome.predictedPostServiceable}, Actual ${actualServiceable}, Stockouts ${actualStockouts}.`,
            provenanceRef: rec.recommendationId,
        });
    }
}
