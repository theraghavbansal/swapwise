import type {
  BenchmarkExperimentReport,
  ScenarioType,
  SensitivityPoint,
  StrategyBenchmarkRow,
  StrategyId,
} from '../shared/types.js';
import { evaluateStationForecasts } from './demandForecast.js';
import { SwapwiseTwinEngine } from './simulator.js';

interface SingleRunOutcome {
  stockoutRatePct: number;
  successfulSwapRatePct: number;
  avgWaitMinutes: number;
  transferDistanceKm: number;
  transferCostUnits: number;
  chargingUtilizationPct: number;
  batteryUtilizationPct: number;
  forecastMae: number;
  recommendationFeasibilityPct: number;
  executionRatePct: number;
  outcomeDeviation: number;
}

function meanStd(values: number[]): { mean: number; std: number } {
  if (values.length === 0) return { mean: 0, std: 0 };
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length;
  return {
    mean: Number(mean.toFixed(2)),
    std: Number(Math.sqrt(variance).toFixed(2)),
  };
}

function runSingleExperiment(params: {
  seed: number;
  strategy: StrategyId;
  scenarioType: ScenarioType;
  horizonTicks: number;
  demandIntensityScale?: number;
  reserveScale?: number;
  betaTransferWeight?: number;
}): SingleRunOutcome {
  const {
    seed,
    strategy,
    scenarioType,
    horizonTicks,
    demandIntensityScale = 1.0,
    reserveScale = 1.0,
    betaTransferWeight = 10,
  } = params;

  const engine = new SwapwiseTwinEngine(
    seed,
    {
      alphaShortage: 14,
      betaTransfer: betaTransferWeight,
      gammaCharging: 6,
      deltaDegradation: 8,
    },
    false,
  );

  if (reserveScale !== 1.0) {
    for (const s of engine.stations) {
      s.minReserveByClass['PACK-L2-48V'] = Math.max(1, Math.round(s.minReserveByClass['PACK-L2-48V'] * reserveScale));
      s.minReserveByClass['PACK-L3-72V'] = Math.max(1, Math.round(s.minReserveByClass['PACK-L3-72V'] * reserveScale));
      s.minReserveByClass['PACK-STD-60V'] = Math.max(1, Math.round(s.minReserveByClass['PACK-STD-60V'] * reserveScale));
    }
  }

  const baseReq = engine.stations.reduce((a, s) => a + s.serviceMetrics.totalRequests, 0);
  const baseDone = engine.stations.reduce((a, s) => a + s.serviceMetrics.fulfilledSwaps, 0);
  const baseMiss = engine.stations.reduce((a, s) => a + s.serviceMetrics.stockouts, 0);
  const baseWait = engine.stations.reduce((a, s) => a + s.serviceMetrics.totalWaitMinutes, 0);

  engine.triggerScenario(
    {
      scenarioType,
      targetStationId: 'STN-02',
      secondaryStationId: 'STN-03',
      severity: 'severe',
    },
    'network_ops_manager',
  );

  // Clear counterfactual pre-recommendations so only the tested strategy governs ticks
  if (strategy !== 'swapwise') {
    engine.recommendations = [];
    engine.incidents = [];
  }

  engine.step(horizonTicks, strategy, demandIntensityScale);

  const deltaReq = Math.max(
    1,
    engine.stations.reduce((a, s) => a + s.serviceMetrics.totalRequests, 0) - baseReq,
  );
  const deltaDone =
    engine.stations.reduce((a, s) => a + s.serviceMetrics.fulfilledSwaps, 0) - baseDone;
  const deltaMiss =
    engine.stations.reduce((a, s) => a + s.serviceMetrics.stockouts, 0) - baseMiss;
  const deltaWait =
    engine.stations.reduce((a, s) => a + s.serviceMetrics.totalWaitMinutes, 0) - baseWait;

  const transferDistanceKm = engine.activeTransfers.reduce((a, t) => a + t.distanceKm, 0);
  const transferCostUnits = engine.activeTransfers.reduce((a, t) => a + t.estimatedCost, 0);

  const ov = engine.getOverviewMetrics();
  const evals = engine.stations.map((s) => evaluateStationForecasts(s, 'all'));
  const mae =
    strategy === 'swapwise'
      ? evals.reduce((a, e) => a + e.models.swapwise.mae, 0) / evals.length
      : evals.reduce((a, e) => a + e.models.naiveMa.mae, 0) / evals.length;

  return {
    stockoutRatePct: Number(((deltaMiss / deltaReq) * 100).toFixed(2)),
    successfulSwapRatePct: Number(((deltaDone / deltaReq) * 100).toFixed(2)),
    avgWaitMinutes: Number((deltaWait / deltaReq).toFixed(2)),
    transferDistanceKm: Number(transferDistanceKm.toFixed(1)),
    transferCostUnits: Number(transferCostUnits.toFixed(1)),
    chargingUtilizationPct: ov.chargerUtilizationPct,
    batteryUtilizationPct: ov.batteryUtilizationPct,
    forecastMae: Number(mae.toFixed(2)),
    recommendationFeasibilityPct: ov.recommendationFeasibilityPct,
    executionRatePct: ov.executionSuccessRatePct,
    outcomeDeviation: ov.meanOutcomeDeviation,
  };
}

const STRATEGY_METADATA: Record<StrategyId, { label: string; description: string }> = {
  baseline_a: {
    label: 'Baseline A · Reactive Local Ops',
    description: 'No predictive intervention; current-state FIFO charging only.',
  },
  baseline_b: {
    label: 'Baseline B · Static Threshold Transfers',
    description: 'Redistributes packs whenever current stock < 2 without forecasts or reserve floor.',
  },
  baseline_c: {
    label: 'Baseline C · Greedy SoC Charging',
    description: 'Prioritises highest-SoC packs locally without cross-station transfer coordination.',
  },
  swapwise: {
    label: 'SWAPWISE · Predictive Constrained Orchestration',
    description: 'Forecast-aware, compatibility-aware, reserve-constrained allocation + smart charging.',
  },
};

export function runMultiSeedBenchmark(params?: {
  scenarioType?: ScenarioType;
  seeds?: number[];
  horizonTicks?: number;
}): BenchmarkExperimentReport {
  const scenarioType = params?.scenarioType ?? 'station_b_45m_story';
  const seeds = params?.seeds ?? [2027, 2028, 2029, 2030, 2031];
  const horizonTicks = params?.horizonTicks ?? 10;

  const strategyIds: StrategyId[] = ['baseline_a', 'baseline_b', 'baseline_c', 'swapwise'];
  const rows: StrategyBenchmarkRow[] = [];

  for (const st of strategyIds) {
    const runs = seeds.map((seed) =>
      runSingleExperiment({
        seed,
        strategy: st,
        scenarioType,
        horizonTicks,
      }),
    );

    rows.push({
      strategy: st,
      label: STRATEGY_METADATA[st].label,
      description: STRATEGY_METADATA[st].description,
      seedsCount: seeds.length,
      metrics: {
        stockoutRatePct: meanStd(runs.map((r) => r.stockoutRatePct)),
        successfulSwapRatePct: meanStd(runs.map((r) => r.successfulSwapRatePct)),
        avgWaitMinutes: meanStd(runs.map((r) => r.avgWaitMinutes)),
        transferDistanceKm: meanStd(runs.map((r) => r.transferDistanceKm)),
        transferCostUnits: meanStd(runs.map((r) => r.transferCostUnits)),
        chargingUtilizationPct: meanStd(runs.map((r) => r.chargingUtilizationPct)),
        batteryUtilizationPct: meanStd(runs.map((r) => r.batteryUtilizationPct)),
        forecastMae: meanStd(runs.map((r) => r.forecastMae)),
        recommendationFeasibilityPct: meanStd(runs.map((r) => r.recommendationFeasibilityPct)),
        executionRatePct: meanStd(runs.map((r) => r.executionRatePct)),
        outcomeDeviation: meanStd(runs.map((r) => r.outcomeDeviation)),
      },
    });
  }

  // Sensitivity Analysis across 3 core operational parameters (using deterministic multi-seed subset)
  const sweepSeeds = seeds.slice(0, 3);
  const demandSweepValues = [0.8, 1.0, 1.25, 1.5];
  const demandMultiplier: SensitivityPoint[] = demandSweepValues.map((val) => {
    const bl = sweepSeeds.map((s) =>
      runSingleExperiment({ seed: s, strategy: 'baseline_a', scenarioType, horizonTicks, demandIntensityScale: val }),
    );
    const sw = sweepSeeds.map((s) =>
      runSingleExperiment({ seed: s, strategy: 'swapwise', scenarioType, horizonTicks, demandIntensityScale: val }),
    );
    return {
      parameterValue: val,
      parameterLabel: `${val}x Demand`,
      baselineAStockoutPct: meanStd(bl.map((r) => r.stockoutRatePct)).mean,
      swapwiseStockoutPct: meanStd(sw.map((r) => r.stockoutRatePct)).mean,
      swapwiseTransferKm: meanStd(sw.map((r) => r.transferDistanceKm)).mean,
    };
  });

  const reserveSweepValues = [0.5, 1.0, 1.5];
  const reserveFloor: SensitivityPoint[] = reserveSweepValues.map((val) => {
    const bl = sweepSeeds.map((s) =>
      runSingleExperiment({ seed: s, strategy: 'baseline_a', scenarioType, horizonTicks, reserveScale: val }),
    );
    const sw = sweepSeeds.map((s) =>
      runSingleExperiment({ seed: s, strategy: 'swapwise', scenarioType, horizonTicks, reserveScale: val }),
    );
    return {
      parameterValue: val,
      parameterLabel: `${val}x Reserve Floor`,
      baselineAStockoutPct: meanStd(bl.map((r) => r.stockoutRatePct)).mean,
      swapwiseStockoutPct: meanStd(sw.map((r) => r.stockoutRatePct)).mean,
      swapwiseTransferKm: meanStd(sw.map((r) => r.transferDistanceKm)).mean,
    };
  });

  const betaSweepValues = [4, 10, 18, 28];
  const transferCostMultiplier: SensitivityPoint[] = betaSweepValues.map((val) => {
    const bl = sweepSeeds.map((s) =>
      runSingleExperiment({ seed: s, strategy: 'baseline_a', scenarioType, horizonTicks, betaTransferWeight: val }),
    );
    const sw = sweepSeeds.map((s) =>
      runSingleExperiment({ seed: s, strategy: 'swapwise', scenarioType, horizonTicks, betaTransferWeight: val }),
    );
    return {
      parameterValue: val,
      parameterLabel: `β=${val} Transfer Penalty`,
      baselineAStockoutPct: meanStd(bl.map((r) => r.stockoutRatePct)).mean,
      swapwiseStockoutPct: meanStd(sw.map((r) => r.stockoutRatePct)).mean,
      swapwiseTransferKm: meanStd(sw.map((r) => r.transferDistanceKm)).mean,
    };
  });

  return {
    runId: `EXP-${Date.now()}`,
    scenarioType,
    seeds,
    horizonTicks,
    generatedAtIso: new Date().toISOString(),
    strategies: rows,
    sensitivity: {
      demandMultiplier,
      reserveFloor,
      transferCostMultiplier,
    },
    limitationsAndFailureCases: [
      'System-wide capacity saturation (>1.5x peak city-wide demand): when every neighboring station sits at or below its safety reserve floor, SWAPWISE refuses unsafe transfers and falls back to driver redirect advisories rather than fabricating stock.',
      'Simultaneous multi-corridor transport disruptions delay physical pack arrival beyond the 60-minute horizon, reducing SWAPWISE advantage to local smart charging reprioritisation.',
      'All results reflect a 20-station, 320-battery synthetic digital twin and Poisson arrival assumptions; real-world field variance requires calibration against live operator telemetry.',
      'Battery health & thermal flags are decision-support review indicators only and never substitute for BMS safety locks or certified diagnostic testing.',
    ],
    assumptionsUsed: {
      stationsCount: 20,
      batteriesCount: 320,
      tickDurationMinutes: 15,
      serviceableSocThresholdPct: 90,
      packNominalCapacityKwh: 3.2,
      forecastHoldoutStrictCausal: true,
      syntheticNetworkOnly: true,
    },
  };
}
