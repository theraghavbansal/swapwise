import { tickHourIst, tickToTimestampIso } from './syntheticCity.js';
/**
 * Generates multi-horizon causal demand forecasts (15-min intervals for next 4 hours)
 * using 3 models:
 *  1) Naive Rolling Moving Average (last 4 intervals)
 *  2) Seasonal Diurnal Profile (station hourly baseline)
 *  3) SWAPWISE Adaptive Contextual Forecaster (Seasonal + EWMA residual + CUSUM Surge Detector + Conformal P10/P50/P90)
 */
export function forecastStationDemand(station, currentTick, horizonBuckets = 16, knownModifierMultiplier = 1) {
    const history = station.demandHistory;
    const recentWindow = history.slice(-4);
    const naiveMaBase = recentWindow.length > 0
        ? recentWindow.reduce((acc, r) => acc + r.totalRequests, 0) / recentWindow.length
        : station.baseHourlyProfile[tickHourIst(currentTick)];
    // Compute causal EWMA residual ratio & CUSUM surge statistic on last 12 intervals
    const lookback = history.slice(-12);
    let ewmaResidual = 0;
    let cusumPos = 0;
    const residualAbsErrors = [];
    for (const row of lookback) {
        const h = tickHourIst(row.tick);
        const seasonal = Math.max(0.25, station.baseHourlyProfile[h]);
        const err = row.totalRequests - seasonal;
        ewmaResidual = 0.38 * err + 0.62 * ewmaResidual;
        cusumPos = Math.max(0, cusumPos + err - 0.35 * Math.sqrt(seasonal));
        residualAbsErrors.push(Math.abs(err));
    }
    const surgeDetected = cusumPos > 2.1 || knownModifierMultiplier > 1.25;
    const sortedErrors = [...residualAbsErrors].sort((a, b) => a - b);
    const empiricalQ80 = sortedErrors.length > 0
        ? sortedErrors[Math.min(sortedErrors.length - 1, Math.floor(sortedErrors.length * 0.82))]
        : 0.9;
    const buckets = [];
    for (let step = 1; step <= horizonBuckets; step++) {
        const targetTick = currentTick + step;
        const h = tickHourIst(targetTick);
        const seasonal = station.baseHourlyProfile[h];
        // Decay residual adaptation gently across horizon unless surge modifier is sustained
        const decay = Math.exp(-0.14 * (step - 1));
        const adaptiveOffset = ewmaResidual * decay;
        const rawPoint = Math.max(0.1, (seasonal + adaptiveOffset) * (step <= 8 ? Math.max(1, knownModifierMultiplier * 0.85) : 1));
        const point = Number(rawPoint.toFixed(2));
        // Heteroscedastic uncertainty widens with sqrt(horizon) + empirical residual quantile
        const spread = Math.max(0.45, (0.55 * Math.sqrt(rawPoint) + 0.45 * empiricalQ80) * (1 + 0.06 * step) * (surgeDetected ? 1.25 : 1));
        const p10 = Number(Math.max(0, point - 1.28 * spread).toFixed(2));
        const p90 = Number((point + 1.28 * spread).toFixed(2));
        buckets.push({
            tick: targetTick,
            timestampIso: tickToTimestampIso(targetTick),
            minutesAhead: step * 15,
            naiveMa: Number(naiveMaBase.toFixed(2)),
            seasonalProfile: Number(seasonal.toFixed(2)),
            swapwiseP10: p10,
            swapwiseP50: point,
            swapwiseP90: p90,
            surgeDetected,
        });
    }
    return buckets;
}
/**
 * Forecast compatibility-specific demand across a forward window [currentTick+1 .. targetTick].
 * Returns expected mean and standard deviation for arrival-time Swap Assurance.
 */
export function forecastClassDemandOverWindow(station, compatibilityClass, currentTick, targetTick, activeMultiplier = 1) {
    const ticks = Math.max(1, targetTick - currentTick);
    const buckets = forecastStationDemand(station, currentTick, ticks, activeMultiplier);
    const share = station.classMix[compatibilityClass] ?? 0.33;
    let mean = 0;
    let variance = 0;
    let surgeDetected = false;
    for (const b of buckets) {
        const m = b.swapwiseP50 * share;
        const halfSpan = Math.max(0.25, ((b.swapwiseP90 - b.swapwiseP10) / 2.56) * share);
        mean += m;
        variance += m + halfSpan * halfSpan;
        if (b.surgeDetected)
            surgeDetected = true;
    }
    return {
        mean: Number(mean.toFixed(2)),
        std: Number(Math.sqrt(variance).toFixed(2)),
        surgeDetected,
    };
}
/**
 * Strict causal walk-forward time-series evaluation on held-out historical ticks.
 * Every prediction at tick t uses ONLY history strictly before t (no data leakage).
 */
export function evaluateStationForecasts(station, regime = 'all') {
    const history = station.demandHistory;
    const startIdx = Math.max(12, history.length - 48);
    let count = 0;
    let naiveAbs = 0;
    let naiveSq = 0;
    let naiveSmape = 0;
    let seasAbs = 0;
    let seasSq = 0;
    let seasSmape = 0;
    let swAbs = 0;
    let swSq = 0;
    let swSmape = 0;
    let covered = 0;
    for (let i = startIdx; i < history.length; i++) {
        const target = history[i];
        const prior = history.slice(Math.max(0, i - 16), i);
        const hour = tickHourIst(target.tick);
        const seasonal = station.baseHourlyProfile[hour];
        // Regime classification based strictly on baseline/prior context + observed intensity
        const isPeak = seasonal >= 2.1;
        const isSurge = target.totalRequests > seasonal * 1.55 + 1.5;
        if (regime === 'calm' && (isPeak || isSurge))
            continue;
        if (regime === 'peak' && (!isPeak || isSurge))
            continue;
        if (regime === 'surge' && !isSurge)
            continue;
        // 1. Naive MA(4)
        const last4 = prior.slice(-4);
        const predNaive = last4.reduce((a, r) => a + r.totalRequests, 0) / Math.max(1, last4.length);
        // 2. Seasonal
        const predSeasonal = seasonal;
        // 3. SWAPWISE causal EWMA + seasonal
        let ewma = 0;
        const resErrors = [];
        for (const r of prior) {
            const s = station.baseHourlyProfile[tickHourIst(r.tick)];
            const e = r.totalRequests - s;
            ewma = 0.35 * e + 0.65 * ewma;
            resErrors.push(Math.abs(e));
        }
        const predSw = Math.max(0.1, seasonal + 0.85 * ewma);
        resErrors.sort((a, b) => a - b);
        const q80 = resErrors[Math.min(resErrors.length - 1, Math.floor(resErrors.length * 0.8))] ?? 1.0;
        const halfBand = Math.max(0.85, 1.28 * (0.5 * Math.sqrt(predSw) + 0.5 * q80));
        const y = target.totalRequests;
        const eN = Math.abs(y - predNaive);
        const eS = Math.abs(y - predSeasonal);
        const eW = Math.abs(y - predSw);
        naiveAbs += eN;
        naiveSq += eN * eN;
        naiveSmape += (2 * eN) / Math.max(0.5, Math.abs(y) + Math.abs(predNaive));
        seasAbs += eS;
        seasSq += eS * eS;
        seasSmape += (2 * eS) / Math.max(0.5, Math.abs(y) + Math.abs(predSeasonal));
        swAbs += eW;
        swSq += eW * eW;
        swSmape += (2 * eW) / Math.max(0.5, Math.abs(y) + Math.abs(predSw));
        if (y >= predSw - halfBand && y <= predSw + halfBand) {
            covered += 1;
        }
        count += 1;
    }
    const safeDiv = (v) => (count > 0 ? Number((v / count).toFixed(2)) : 0);
    const safeSqrt = (v) => (count > 0 ? Number(Math.sqrt(v / count).toFixed(2)) : 0);
    return {
        stationId: station.stationId,
        regime,
        holdoutCount: count,
        models: {
            naiveMa: {
                mae: safeDiv(naiveAbs),
                rmse: safeSqrt(naiveSq),
                smape: Number((safeDiv(naiveSmape) * 100).toFixed(1)),
            },
            seasonal: {
                mae: safeDiv(seasAbs),
                rmse: safeSqrt(seasSq),
                smape: Number((safeDiv(seasSmape) * 100).toFixed(1)),
            },
            swapwise: {
                mae: safeDiv(swAbs),
                rmse: safeSqrt(swSq),
                smape: Number((safeDiv(swSmape) * 100).toFixed(1)),
                interval80CoveragePct: count > 0 ? Number(((covered / count) * 100).toFixed(1)) : 80,
            },
        },
    };
}
