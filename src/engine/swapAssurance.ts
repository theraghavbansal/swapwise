import type {
  ActiveTransfer,
  BatteryPack,
  CompatibilityClass,
  ReservationRecord,
  Station,
  SwapAssuranceAlternative,
  SwapAssuranceQuery,
  SwapAssuranceResponse,
  TransferLink,
} from '../shared/types.js';
import { forecastClassDemandOverWindow } from './demandForecast.js';
import { TICK_MINUTES } from './syntheticCity.js';

/**
 * Poisson cumulative probability P(X <= k) for integer k >= 0
 */
function poissonCdf(k: number, lambda: number): number {
  if (k < 0) return 0;
  if (lambda <= 0.0001) return 1;
  let sum = 0;
  let term = Math.exp(-lambda);
  sum += term;
  for (let i = 1; i <= k; i++) {
    term *= lambda / i;
    sum += term;
    if (sum >= 0.99999) return 1;
  }
  return Math.min(1, sum);
}

/**
 * Computes arrival-time Swap Assurance for a target station & compatibility class.
 * Projects station inventory trajectory over [currentTick, arrivalTick] rather than
 * using naive current stock counts, models uncertainty explicitly across demand regimes,
 * and suggests ranked alternative stations when confidence is low.
 */
export function computeSwapAssurance(params: {
  query: SwapAssuranceQuery;
  stations: Station[];
  batteries: BatteryPack[];
  links: TransferLink[];
  activeTransfers: ActiveTransfer[];
  reservations: ReservationRecord[];
  currentTick: number;
  demandMultipliers: Map<string, number>;
  calibrationBrierScore: number;
  skipAlternatives?: boolean;
}): SwapAssuranceResponse {
  const {
    query,
    stations,
    batteries,
    links,
    activeTransfers,
    reservations,
    currentTick,
    demandMultipliers,
    calibrationBrierScore,
    skipAlternatives = false,
  } = params;

  const station = stations.find((s) => s.stationId === query.targetStationId) ?? stations[0];
  const etaTicks = Math.max(1, Math.ceil(query.etaMinutes / TICK_MINUTES));
  const arrivalTick = currentTick + etaTicks;
  const compClass = query.compatibilityClass;

  const currentServiceable = station.inventoryByClassAndState[compClass].available;
  const activeReservations = reservations.filter(
    (r) =>
      r.stationId === station.stationId &&
      r.compatibilityClass === compClass &&
      r.status === 'active' &&
      r.expiresTick >= currentTick,
  ).length;

  if (station.operatingStatus === 'closed') {
    const alternatives = skipAlternatives
      ? []
      : rankAlternatives({
          originStation: station,
          compClass,
          baseEtaMinutes: query.etaMinutes,
          stations,
          batteries,
          links,
          activeTransfers,
          reservations,
          currentTick,
          demandMultipliers,
          calibrationBrierScore,
        });

    return {
      query,
      stationName: station.name,
      stationStatus: station.operatingStatus,
      currentServiceableCount: 0,
      projectedAtArrival: {
        etaTick: arrivalTick,
        expectedChargeCompletions: 0,
        expectedTransferArrivals: 0,
        existingReservations: activeReservations,
        expectedIncomingDemandMean: 0,
        expectedIncomingDemandStd: 0,
        projectedServiceableP10: 0,
        projectedServiceableP50: 0,
        projectedServiceableP90: 0,
      },
      swapProbability: 0,
      availabilityCategory: 'At Risk / Low',
      experimentalLabel: 'Simulated Arrival-Time Estimate (Experimental — Not a Fulfilment Guarantee)',
      expectedWaitMinutes: 45,
      calibrationBrierScore,
      reservationState: 'forecast_only',
      explanation: [
        `${station.name} is currently CLOSED; no swaps can be fulfilled on arrival.`,
        'Select one of the recommended nearby alternative stations with compatible serviceable inventory.',
      ],
      alternatives,
    };
  }

  // 1. Estimate charging completions expected to hit >= 90% SoC before arrivalTick
  const chargingPacksAtStation = batteries.filter(
    (b) =>
      b.stationId === station.stationId &&
      b.compatibilityClass === compClass &&
      b.state === 'charging' &&
      b.chargerSlotId !== null,
  );

  let expectedChargeCompletions = 0;
  let soonestChargeMinutesAfterArrival: number | null = null;
  for (const pack of chargingPacksAtStation) {
    const slot = station.chargerSlots.find((sl) => sl.slotId === pack.chargerSlotId);
    if (!slot || !slot.operational) continue;
    const kw = Math.max(0.8, slot.allocatedPowerKw || Math.min(slot.maxPowerKw, pack.maxChargeKw));
    // Pack capacity ~ 3.2 kWh -> % per 15m tick
    const socGainPerTick = (kw * (TICK_MINUTES / 60) / 3.2) * 100;
    const ticksNeeded = Math.ceil(Math.max(0, 90 - pack.soc) / Math.max(3, socGainPerTick));
    if (ticksNeeded <= etaTicks) {
      expectedChargeCompletions += 1;
    } else {
      const waitMin = (ticksNeeded - etaTicks) * TICK_MINUTES;
      if (soonestChargeMinutesAfterArrival === null || waitMin < soonestChargeMinutesAfterArrival) {
        soonestChargeMinutesAfterArrival = waitMin;
      }
    }
  }

  // 2. Active in-transit transfers arriving at or before arrivalTick
  const incomingTransfers = activeTransfers.filter(
    (t) =>
      t.status === 'in_transit' &&
      t.toStationId === station.stationId &&
      t.compatibilityClass === compClass,
  );
  let expectedTransferArrivals = 0;
  for (const tr of incomingTransfers) {
    if (tr.etaTick <= arrivalTick) {
      expectedTransferArrivals += tr.batteryIds.length;
    }
  }

  // 3. Demand over [currentTick .. arrivalTick]
  const multiplier = demandMultipliers.get(station.stationId) ?? 1;
  const demandStats = forecastClassDemandOverWindow(
    station,
    compClass,
    currentTick,
    arrivalTick,
    multiplier,
  );

  // Supply at arrival before incoming demand
  const grossProjectedSupply =
    currentServiceable + expectedChargeCompletions + expectedTransferArrivals;

  // Convolve demand uncertainty across 3 regimes (low P15, mid P50, high P85)
  const lambdaLow = Math.max(0.05, demandStats.mean - 0.9 * demandStats.std);
  const lambdaMid = Math.max(0.05, demandStats.mean);
  const lambdaHigh = Math.max(0.1, demandStats.mean + 0.9 * demandStats.std);

  const supplyBound = grossProjectedSupply - 1;
  const probLow = poissonCdf(supplyBound, lambdaLow);
  const probMid = poissonCdf(supplyBound, lambdaMid);
  const probHigh = poissonCdf(supplyBound, lambdaHigh);

  let swapProbability = 0.25 * probLow + 0.5 * probMid + 0.25 * probHigh;
  if (station.operatingStatus === 'restricted' || station.operatingStatus === 'disrupted') {
    swapProbability *= 0.92;
  }
  swapProbability = Number(Math.max(0.02, Math.min(0.99, swapProbability)).toFixed(3));

  const projectedP50 = Math.max(0, Math.round(grossProjectedSupply - demandStats.mean));
  const projectedP10 = Math.max(
    0,
    Math.round(grossProjectedSupply - (demandStats.mean + 1.28 * demandStats.std)),
  );
  const projectedP90 = Math.max(
    0,
    Math.round(grossProjectedSupply - Math.max(0, demandStats.mean - 1.28 * demandStats.std)),
  );

  const availabilityCategory: SwapAssuranceResponse['availabilityCategory'] =
    swapProbability >= 0.8 ? 'High Confidence' : swapProbability >= 0.5 ? 'Moderate Confidence' : 'At Risk / Low';

  const expectedWaitMinutes =
    swapProbability >= 0.85
      ? Number((1.5 + (1 - swapProbability) * 6).toFixed(1))
      : swapProbability >= 0.5
        ? Number((3.5 + (1 - swapProbability) * 14).toFixed(1))
        : Number(
            Math.max(
              8,
              soonestChargeMinutesAfterArrival ?? 18 + Math.max(0, demandStats.mean - grossProjectedSupply) * 6,
            ).toFixed(1),
          );

  const explanation: string[] = [
    `Current ${compClass} serviceable stock: ${currentServiceable} pack(s) (excluding ${activeReservations} active reservation(s)).`,
    `In next ${query.etaMinutes} min (${etaTicks} tick): +${expectedChargeCompletions} charging completion(s) & +${expectedTransferArrivals} arriving transfer(s).`,
    `Forecast competing demand before arrival: ${demandStats.mean.toFixed(1)} ± ${demandStats.std.toFixed(1)} requests${demandStats.surgeDetected ? ' (surge detected)' : ''}.`,
    `Projected serviceable range at arrival [P10–P90]: ${projectedP10}–${projectedP90} packs (P50: ${projectedP50}).`,
  ];

  const alternatives = skipAlternatives
    ? []
    : rankAlternatives({
        originStation: station,
        compClass,
        baseEtaMinutes: query.etaMinutes,
        stations,
        batteries,
        links,
        activeTransfers,
        reservations,
        currentTick,
        demandMultipliers,
        calibrationBrierScore,
      });

  return {
    query,
    stationName: station.name,
    stationStatus: station.operatingStatus,
    currentServiceableCount: currentServiceable,
    projectedAtArrival: {
      etaTick: arrivalTick,
      expectedChargeCompletions,
      expectedTransferArrivals,
      existingReservations: activeReservations,
      expectedIncomingDemandMean: demandStats.mean,
      expectedIncomingDemandStd: demandStats.std,
      projectedServiceableP10: projectedP10,
      projectedServiceableP50: projectedP50,
      projectedServiceableP90: projectedP90,
    },
    swapProbability,
    availabilityCategory,
    experimentalLabel: 'Simulated Arrival-Time Estimate (Experimental — Not a Fulfilment Guarantee)',
    expectedWaitMinutes,
    calibrationBrierScore,
    reservationState: 'forecast_only',
    explanation,
    alternatives,
  };
}

function rankAlternatives(params: {
  originStation: Station;
  compClass: CompatibilityClass;
  baseEtaMinutes: number;
  stations: Station[];
  batteries: BatteryPack[];
  links: TransferLink[];
  activeTransfers: ActiveTransfer[];
  reservations: ReservationRecord[];
  currentTick: number;
  demandMultipliers: Map<string, number>;
  calibrationBrierScore: number;
}): SwapAssuranceAlternative[] {
  const {
    originStation,
    compClass,
    baseEtaMinutes,
    stations,
    batteries,
    links,
    activeTransfers,
    reservations,
    currentTick,
    demandMultipliers,
    calibrationBrierScore,
  } = params;

  const candidates = stations
    .filter((s) => s.stationId !== originStation.stationId && s.operatingStatus !== 'closed')
    .map((cand) => {
      const link = links.find(
        (l) => l.fromStationId === originStation.stationId && l.toStationId === cand.stationId,
      );
      const dx = cand.coordinates.x - originStation.coordinates.x;
      const dy = cand.coordinates.y - originStation.coordinates.y;
      const approxKm = link ? link.distanceKm : Number((Math.hypot(dx, dy) / 38).toFixed(1));
      const detourMinutes = Math.max(4, Math.round(approxKm * 2.1));
      const adjustedEtaMinutes = baseEtaMinutes + detourMinutes;

      const evalRes = computeSwapAssurance({
        query: {
          targetStationId: cand.stationId,
          compatibilityClass: compClass,
          etaMinutes: adjustedEtaMinutes,
        },
        stations,
        batteries,
        links,
        activeTransfers,
        reservations,
        currentTick,
        demandMultipliers,
        calibrationBrierScore,
        skipAlternatives: true,
      });

      const score = evalRes.swapProbability * 100 - detourMinutes * 1.4 - evalRes.expectedWaitMinutes * 0.6;
      return {
        score,
        item: {
          stationId: cand.stationId,
          stationName: cand.name,
          zone: cand.zone,
          distanceKm: Number(approxKm.toFixed(1)),
          detourMinutes,
          adjustedEtaMinutes,
          currentServiceable: evalRes.currentServiceableCount,
          projectedServiceableP50: evalRes.projectedAtArrival.projectedServiceableP50,
          swapProbability: evalRes.swapProbability,
          confidenceBand:
            evalRes.swapProbability >= 0.8
              ? ('high' as const)
              : evalRes.swapProbability >= 0.5
                ? ('moderate' as const)
                : ('low' as const),
          expectedWaitMinutes: evalRes.expectedWaitMinutes,
        },
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
    .map((x) => x.item);

  return candidates;
}
