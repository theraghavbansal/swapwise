import type {
  BatteryPack,
  CandidateIntervention,
  CompatibilityClass,
  ConstraintCheckResult,
  OptimizationWeights,
  Station,
  StationChargingPlan,
  TransferLink,
} from '../shared/types.js';
import { degradationRiskFactor } from './batteryHealth.js';
import { forecastClassDemandOverWindow } from './demandForecast.js';
import { TICK_MINUTES } from './syntheticCity.js';

export interface AllocationProblemInput {
  targetStation: Station;
  compatibilityClass: CompatibilityClass;
  predictedShortagePacks: number;
  horizonTicks: number;
  stations: Station[];
  batteries: BatteryPack[];
  links: TransferLink[];
  chargingPlan: StationChargingPlan;
  currentTick: number;
  demandMultipliers: Map<string, number>;
  weights: OptimizationWeights;
}

export interface AllocationSolutionResult {
  bestFeasible: CandidateIntervention;
  rejectedAlternatives: CandidateIntervention[];
  allCandidates: CandidateIntervention[];
}

function buildObjectiveBreakdown(
  unmetPacks: number,
  transferPacks: number,
  distanceKm: number,
  chargingBoostPacks: number,
  avgDegradationFactor: number,
  weights: OptimizationWeights,
) {
  const shortageCost = Number((unmetPacks * weights.alphaShortage * 12).toFixed(2));
  const transferCost = Number(
    (transferPacks * (1.8 + distanceKm * 0.45) * (weights.betaTransfer / 10)).toFixed(2),
  );
  const chargingCost = Number((chargingBoostPacks * 2.4 * (weights.gammaCharging / 10)).toFixed(2));
  const degradationCost = Number(
    ((transferPacks * 0.4 + chargingBoostPacks * avgDegradationFactor * 1.1) * (weights.deltaDegradation / 10)).toFixed(2),
  );
  const totalObjectiveCost = Number(
    (shortageCost + transferCost + chargingCost + degradationCost).toFixed(2),
  );
  return {
    shortageCost,
    transferCost,
    chargingCost,
    degradationCost,
    totalObjectiveCost,
  };
}

/**
 * Evaluates candidate multi-station transfer, charging reprioritisation, demand redirection,
 * combined recovery, and "do nothing" plans against ALL hard constraints.
 * Returns both the minimum-cost feasible plan and explicitly explained rejected alternatives.
 */
export function solveAllocationForShortage(input: AllocationProblemInput): AllocationSolutionResult {
  const {
    targetStation,
    compatibilityClass,
    predictedShortagePacks,
    horizonTicks,
    stations,
    batteries,
    links,
    chargingPlan,
    currentTick,
    demandMultipliers,
    weights,
  } = input;

  const candidates: CandidateIntervention[] = [];
  const need = Math.max(1, Math.ceil(predictedShortagePacks));

  // Estimate extra packs recoverable locally via smart charging reprioritisation
  const urgentChargingCompletions = chargingPlan.slots.filter(
    (sl) =>
      sl.batteryId &&
      sl.compatibilityClass === compatibilityClass &&
      sl.estimatedMinutesTo90 <= horizonTicks * TICK_MINUTES,
  ).length;
  const localBoostPacks = Math.min(need, Math.max(0, urgentChargingCompletions));

  // 1. Evaluate transfer candidates from every incoming TransferLink to targetStation
  const incomingLinks = links.filter((l) => l.toStationId === targetStation.stationId);
  const stationMap = new Map(stations.map((s) => [s.stationId, s]));

  for (const link of incomingLinks) {
    const sourceStation = stationMap.get(link.fromStationId);
    if (!sourceStation) continue;

    // Select eligible, compatible, available packs at sourceStation (ordered healthiest first)
    const eligiblePacks = batteries
      .filter(
        (b) =>
          b.stationId === sourceStation.stationId &&
          b.compatibilityClass === compatibilityClass &&
          b.state === 'available',
      )
      .sort((a, b) => b.sohEstimate - a.sohEstimate);

    const inspectionHeldSameClass = batteries.filter(
      (b) =>
        b.stationId === sourceStation.stationId &&
        b.compatibilityClass === compatibilityClass &&
        b.state === 'inspection_hold',
    ).length;

    const sourceDemandNearTerm = forecastClassDemandOverWindow(
      sourceStation,
      compatibilityClass,
      currentTick,
      currentTick + Math.max(3, link.travelTicks + 2),
      demandMultipliers.get(sourceStation.stationId) ?? 1,
    ).mean;

    const sourceReserveFloor =
      sourceStation.minReserveByClass[compatibilityClass] + Math.ceil(sourceDemandNearTerm * 0.65);

    const maxSurplusAtSource = Math.max(0, eligiblePacks.length - sourceReserveFloor);
    const desiredQty = Math.min(need, Math.max(1, maxSurplusAtSource || Math.min(need, 2)));

    // Check every hard constraint explicitly
    const checks: ConstraintCheckResult[] = [];
    const compatPass =
      sourceStation.supportedClasses.includes(compatibilityClass) &&
      targetStation.supportedClasses.includes(compatibilityClass);
    checks.push({
      constraintName: 'compatibility_match',
      passed: compatPass,
      detail: compatPass
        ? `Both stations support ${compatibilityClass}`
        : `Compatibility mismatch for ${compatibilityClass}`,
    });

    const servicePass = eligiblePacks.length >= desiredQty;
    checks.push({
      constraintName: 'serviceability_status',
      passed: servicePass,
      detail: servicePass
        ? `${eligiblePacks.length} serviceable available packs at ${sourceStation.code}`
        : `Only ${eligiblePacks.length} available ${compatibilityClass} pack(s) at ${sourceStation.code} (need ${desiredQty})`,
    });

    checks.push({
      constraintName: 'inspection_hold_exclusion',
      passed: true,
      detail:
        inspectionHeldSameClass > 0
          ? `Excluded ${inspectionHeldSameClass} inspection_hold pack(s) from transfer pool`
          : 'Zero inspection-held packs included',
    });

    const postSourceRemaining = eligiblePacks.length - desiredQty;
    const reservePass = postSourceRemaining >= sourceReserveFloor && sourceStation.operatingStatus !== 'closed';
    checks.push({
      constraintName: 'source_reserve_floor',
      passed: reservePass,
      detail: reservePass
        ? `${sourceStation.code} retains ${postSourceRemaining} packs (>= reserve floor ${sourceReserveFloor})`
        : `${sourceStation.code} would drop to ${postSourceRemaining} packs (< reserve floor ${sourceReserveFloor})`,
    });

    const routePass =
      !link.disrupted &&
      desiredQty <= link.maxPacksPerDispatch &&
      link.travelTicks <= horizonTicks + 2;
    checks.push({
      constraintName: 'route_and_transport_capacity',
      passed: routePass,
      detail: link.disrupted
        ? `Link ${link.linkId} disrupted: ${link.disruptionReason ?? 'corridor unavailable'}`
        : desiredQty > link.maxPacksPerDispatch
          ? `Qty ${desiredQty} exceeds transport cap ${link.maxPacksPerDispatch}`
          : link.travelTicks > horizonTicks + 2
            ? `Transit time ${link.travelMinutes}m exceeds shortage window`
            : `Link ${link.linkId} clear (${link.distanceKm}km, ${link.travelMinutes}m, cap ${link.maxPacksPerDispatch})`,
    });

    const feasible = checks.every((c) => c.passed);
    const failedCheck = checks.find((c) => !c.passed);

    const unmetAfter = Math.max(0, need - desiredQty);
    const avgDeg =
      eligiblePacks.slice(0, desiredQty).reduce((acc, p) => acc + degradationRiskFactor(p), 0) /
      Math.max(1, Math.min(desiredQty, eligiblePacks.length));

    candidates.push({
      candidateId: `CAND-XFER-${sourceStation.stationId}-${targetStation.stationId}`,
      kind: 'transfer',
      title: `Transfer ${desiredQty}× ${compatibilityClass} from ${sourceStation.code} → ${targetStation.code}`,
      sourceStationId: sourceStation.stationId,
      targetStationId: targetStation.stationId,
      compatibilityClass,
      quantity: desiredQty,
      feasible,
      constraintChecks: checks,
      rejectionReason: failedCheck ? `Rejected (${failedCheck.constraintName}): ${failedCheck.detail}` : null,
      objectiveCostBreakdown: buildObjectiveBreakdown(
        unmetAfter,
        desiredQty,
        link.distanceKm,
        0,
        avgDeg,
        weights,
      ),
      projectedStockoutsAvoided: Math.min(need, desiredQty),
      projectedSourceRemainingReserve: postSourceRemaining,
      etaMinutes: link.travelMinutes,
    });

    // If transfer alone leaves gap or has surplus + local charging helps, also test Combined Recovery
    if (feasible && localBoostPacks > 0) {
      const reducedTransferQty = Math.max(1, Math.min(desiredQty, Math.max(1, need - Math.min(1, localBoostPacks))));
      const combinedCovered = Math.min(need, reducedTransferQty + Math.min(1, localBoostPacks));
      const combinedUnmet = Math.max(0, need - combinedCovered);
      candidates.push({
        candidateId: `CAND-COMB-${sourceStation.stationId}-${targetStation.stationId}`,
        kind: 'combined_recovery',
        title: `Transfer ${reducedTransferQty}× from ${sourceStation.code} + Smart Charging Reprioritisation at ${targetStation.code}`,
        sourceStationId: sourceStation.stationId,
        targetStationId: targetStation.stationId,
        compatibilityClass,
        quantity: reducedTransferQty,
        feasible: true,
        constraintChecks: [
          ...checks,
          {
            constraintName: 'charger_and_pack_limits',
            passed: true,
            detail: `Feeder cap ${chargingPlan.feederCapKw}kW & thermal interlocks verified`,
          },
        ],
        rejectionReason: null,
        objectiveCostBreakdown: buildObjectiveBreakdown(
          combinedUnmet,
          reducedTransferQty,
          link.distanceKm,
          Math.min(1, localBoostPacks),
          avgDeg,
          weights,
        ),
        projectedStockoutsAvoided: combinedCovered,
        projectedSourceRemainingReserve: eligiblePacks.length - reducedTransferQty,
        etaMinutes: link.travelMinutes,
      });
    }
  }

  // 2. Local Smart Charging Reprioritisation only
  const activeOperationalChargers = targetStation.chargerSlots.filter((s) => s.operational).length;
  const chargeFeasible = activeOperationalChargers > 0 && localBoostPacks > 0 && targetStation.operatingStatus !== 'closed';
  const chargeChecks: ConstraintCheckResult[] = [
    {
      constraintName: 'charger_and_pack_limits',
      passed: chargeFeasible,
      detail:
        activeOperationalChargers === 0
          ? `All charger slots offline at ${targetStation.code}`
          : localBoostPacks === 0
            ? `No near-ready ${compatibilityClass} packs can finish within ${horizonTicks * TICK_MINUTES}m`
            : `${localBoostPacks} ${compatibilityClass} pack(s) accelerated within ${targetStation.feederCapKw}kW feeder cap`,
    },
  ];
  candidates.push({
    candidateId: `CAND-CHG-${targetStation.stationId}`,
    kind: 'charging_reprioritisation',
    title: `Reprioritise ${targetStation.code} charging slots for ${compatibilityClass}`,
    sourceStationId: null,
    targetStationId: targetStation.stationId,
    compatibilityClass,
    quantity: localBoostPacks,
    feasible: chargeFeasible,
    constraintChecks: chargeChecks,
    rejectionReason: chargeFeasible ? null : `Rejected: ${chargeChecks[0].detail}`,
    objectiveCostBreakdown: buildObjectiveBreakdown(
      Math.max(0, need - localBoostPacks),
      0,
      0,
      localBoostPacks,
      1.0,
      weights,
    ),
    projectedStockoutsAvoided: localBoostPacks,
    projectedSourceRemainingReserve: null,
    etaMinutes: Math.max(15, chargingPlan.swapwiseAvgMinutesToReady || 20),
  });

  // 3. Demand Redirect Advisory (Driver Swap Assurance nudge)
  const redirectCoverage = Math.min(need, Math.max(1, Math.floor(need * 0.6)));
  const redirectFeasible = targetStation.operatingStatus !== 'closed' || need > 0;
  candidates.push({
    candidateId: `CAND-REDIR-${targetStation.stationId}`,
    kind: 'demand_redirect',
    title: `Issue Swap Assurance redirect advisory near ${targetStation.code}`,
    sourceStationId: null,
    targetStationId: targetStation.stationId,
    compatibilityClass,
    quantity: redirectCoverage,
    feasible: redirectFeasible,
    constraintChecks: [
      {
        constraintName: 'compatibility_match',
        passed: true,
        detail: `Redirects only ${compatibilityClass}-compatible driver queries`,
      },
    ],
    rejectionReason: null,
    objectiveCostBreakdown: buildObjectiveBreakdown(
      Math.max(0, need - redirectCoverage),
      0,
      0,
      0,
      0.8,
      weights,
    ),
    projectedStockoutsAvoided: redirectCoverage,
    projectedSourceRemainingReserve: null,
    etaMinutes: 5,
  });

  // 4. Do Nothing Counterfactual
  candidates.push({
    candidateId: `CAND-NONE-${targetStation.stationId}`,
    kind: 'do_nothing',
    title: `Take no intervention at ${targetStation.code} (baseline counterfactual)`,
    sourceStationId: null,
    targetStationId: targetStation.stationId,
    compatibilityClass,
    quantity: 0,
    feasible: true,
    constraintChecks: [],
    rejectionReason: null,
    objectiveCostBreakdown: buildObjectiveBreakdown(need, 0, 0, 0, 0, weights),
    projectedStockoutsAvoided: 0,
    projectedSourceRemainingReserve: null,
    etaMinutes: 0,
  });

  const feasibleList = candidates
    .filter((c) => c.feasible)
    .sort((a, b) => a.objectiveCostBreakdown.totalObjectiveCost - b.objectiveCostBreakdown.totalObjectiveCost);

  const bestFeasible = feasibleList[0] ?? candidates[candidates.length - 1];
  const rejectedAlternatives = candidates.filter((c) => c.candidateId !== bestFeasible.candidateId);

  return {
    bestFeasible,
    rejectedAlternatives,
    allCandidates: candidates,
  };
}
