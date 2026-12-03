import type { AnomalyIndicator, BatteryPack, CompatibilityClass } from '../shared/types.js';

const REVIEW_DISCLAIMER =
  'Indicator for qualified human review — NOT a BMS safety certification or diagnostic clearance.';

interface PeerStats {
  meanTemp: number;
  stdTemp: number;
  meanIr: number;
  stdIr: number;
}

function computePeerStats(batteries: BatteryPack[]): Record<CompatibilityClass, PeerStats> {
  const classes: CompatibilityClass[] = ['PACK-L2-48V', 'PACK-L3-72V', 'PACK-STD-60V'];
  const out = {} as Record<CompatibilityClass, PeerStats>;

  for (const c of classes) {
    const group = batteries.filter((b) => b.compatibilityClass === c);
    const n = Math.max(1, group.length);
    const meanTemp = group.reduce((a, b) => a + b.temperatureC, 0) / n;
    const meanIr = group.reduce((a, b) => a + b.internalResistanceMohm, 0) / n;
    const varTemp = group.reduce((a, b) => a + (b.temperatureC - meanTemp) ** 2, 0) / n;
    const varIr = group.reduce((a, b) => a + (b.internalResistanceMohm - meanIr) ** 2, 0) / n;
    out[c] = {
      meanTemp,
      stdTemp: Math.max(1.8, Math.sqrt(varTemp)),
      meanIr,
      stdIr: Math.max(2.5, Math.sqrt(varIr)),
    };
  }
  return out;
}

/**
 * Evaluates simulated battery telemetry & lifecycle signals against peer cohorts.
 * Surfaces review indicators with quantitative evidence while never overriding BMS locks
 * or claiming safety certification.
 */
export function evaluateFleetHealthSignals(batteries: BatteryPack[], currentTick: number): void {
  const peers = computePeerStats(batteries);

  for (const pack of batteries) {
    const stat = peers[pack.compatibilityClass];
    const nextFlags: AnomalyIndicator[] = [];

    const tempZ = (pack.temperatureC - stat.meanTemp) / stat.stdTemp;
    if (pack.temperatureC >= pack.thermalLimitC - 1.5 || tempZ >= 2.4) {
      nextFlags.push({
        code: 'THERMAL_DRIFT',
        severity: pack.temperatureC >= pack.thermalLimitC - 1.0 || tempZ >= 3.0 ? 'review_required' : 'watch',
        evidence: `Simulated pack temp ${pack.temperatureC.toFixed(1)}°C (+${tempZ.toFixed(1)}σ vs ${pack.compatibilityClass} cohort mean ${stat.meanTemp.toFixed(1)}°C; thermal limit ${pack.thermalLimitC}°C).`,
        zScore: Number(tempZ.toFixed(2)),
        disclaimer: REVIEW_DISCLAIMER,
        detectedAtTick: currentTick,
      });
    }

    const irZ = (pack.internalResistanceMohm - stat.meanIr) / stat.stdIr;
    const nominalV =
      pack.compatibilityClass === 'PACK-L2-48V' ? 48 : pack.compatibilityClass === 'PACK-STD-60V' ? 60 : 72;
    const expectedV = nominalV * (0.89 + (pack.soc / 100) * 0.16);
    const voltageDiffPct = ((expectedV - pack.voltageV) / expectedV) * 100;

    if (irZ >= 2.3 || voltageDiffPct >= 5.5) {
      nextFlags.push({
        code: 'VOLTAGE_SAG',
        severity: irZ >= 3.0 || voltageDiffPct >= 7.5 ? 'review_required' : 'watch',
        evidence: `Impedance ${pack.internalResistanceMohm.toFixed(1)}mΩ (+${irZ.toFixed(1)}σ) & terminal voltage ${pack.voltageV.toFixed(2)}V (${voltageDiffPct.toFixed(1)}% below nominal SoC curve).`,
        zScore: Number(Math.max(irZ, voltageDiffPct / 2.2).toFixed(2)),
        disclaimer: REVIEW_DISCLAIMER,
        detectedAtTick: currentTick,
      });
    }

    const expectedSoh = Math.max(72, 100 - pack.cycleCount * 0.022);
    const sohGap = expectedSoh - pack.sohEstimate;
    if (sohGap >= 5.5) {
      nextFlags.push({
        code: 'SOH_DECAY_OUTLIER',
        severity: sohGap >= 8.0 ? 'review_required' : 'watch',
        evidence: `Estimated SoH ${pack.sohEstimate.toFixed(1)}% trails cycle-age peer expectation (${expectedSoh.toFixed(1)}% at ${pack.cycleCount} cycles) by ${sohGap.toFixed(1)} pts.`,
        zScore: Number((sohGap / 2.1).toFixed(2)),
        disclaimer: REVIEW_DISCLAIMER,
        detectedAtTick: currentTick,
      });
    }

    pack.anomalyFlags = nextFlags;
  }
}

export function degradationRiskFactor(pack: BatteryPack): number {
  const sohPenalty = Math.max(0, (92 - pack.sohEstimate) / 20);
  const thermalPenalty = Math.max(0, (pack.temperatureC - 35) / 10);
  const anomalyPenalty = pack.anomalyFlags.length > 0 ? 0.65 : 0;
  return Number((1 + sohPenalty + thermalPenalty + anomalyPenalty).toFixed(2));
}
