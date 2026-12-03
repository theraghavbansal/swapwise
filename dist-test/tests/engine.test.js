import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { runMultiSeedBenchmark } from '../src/engine/experiments.js';
import { SwapwiseTwinEngine } from '../src/engine/simulator.js';
import { TOTAL_BATTERIES } from '../src/engine/syntheticCity.js';
import { createSwapwiseApp } from '../src/server/index.js';
describe('SWAPWISE Digital Twin & Optimisation Engine', () => {
    it('maintains strict 320-battery conservation and zero double-counting across steps & scenarios', () => {
        const engine = new SwapwiseTwinEngine(2027);
        assert.equal(engine.batteries.length, TOTAL_BATTERIES);
        assert.equal(engine.stations.length, 20);
        assert.equal(engine.getIntegrityReport().passed, true);
        engine.triggerScenario({ scenarioType: 'station_b_45m_story' }, 'network_ops_manager');
        assert.equal(engine.getIntegrityReport().passed, true);
        const pending = engine.recommendations.find((r) => r.status === 'pending_approval');
        if (pending) {
            const dec = engine.decideRecommendation(pending.recommendationId, 'approve', 'network_ops_manager');
            assert.equal(dec.ok, true);
        }
        engine.step(6, 'manual_hitl');
        const report = engine.getIntegrityReport();
        assert.equal(report.passed, true);
        assert.equal(report.duplicateBatteryIds.length, 0);
        assert.equal(report.reconciliationErrors.length, 0);
        assert.equal(report.chargerLimitViolations.length, 0);
    });
    it('is strictly deterministic for identical seeds and scenario sequences', () => {
        const runA = new SwapwiseTwinEngine(4040);
        const runB = new SwapwiseTwinEngine(4040);
        runA.triggerScenario({ scenarioType: 'demand_surge', targetStationId: 'STN-02', severity: 'severe' }, 'network_ops_manager');
        runB.triggerScenario({ scenarioType: 'demand_surge', targetStationId: 'STN-02', severity: 'severe' }, 'network_ops_manager');
        runA.step(5, 'swapwise');
        runB.step(5, 'swapwise');
        assert.deepEqual(runA.getOverviewMetrics(), runB.getOverviewMetrics());
        assert.deepEqual(runA.batteries.map((b) => [b.batteryId, b.state, b.soc]), runB.batteries.map((b) => [b.batteryId, b.state, b.soc]));
    });
    it('enforces hard constraints: inspection_hold packs excluded & source reserves preserved', () => {
        const engine = new SwapwiseTwinEngine(2027);
        engine.triggerScenario({ scenarioType: 'station_b_45m_story' }, 'network_ops_manager');
        const heldIds = new Set(engine.batteries.filter((b) => b.state === 'inspection_hold').map((b) => b.batteryId));
        assert.ok(heldIds.size > 0);
        for (const rec of engine.recommendations) {
            assert.equal(rec.recommendedAction.feasible, true);
            for (const check of rec.recommendedAction.constraintChecks) {
                assert.equal(check.passed, true);
            }
            if (rec.recommendedAction.kind === 'transfer' && rec.recommendedAction.sourceStationId) {
                const src = engine.stations.find((s) => s.stationId === rec.recommendedAction.sourceStationId);
                const minRes = src.minReserveByClass[rec.compatibilityClass];
                assert.ok((rec.recommendedAction.projectedSourceRemainingReserve ?? 0) >= minRes);
            }
        }
        const blocked = engine.toggleBatteryInspectionHold('BAT-0001', 'place_hold', 'ev_driver', 'test');
        assert.equal(blocked.ok, false);
    });
    it('updates Swap Assurance arrival probability and supports live reservations', () => {
        const engine = new SwapwiseTwinEngine(2027);
        const before = engine.querySwapAssurance({
            targetStationId: 'STN-02',
            compatibilityClass: 'PACK-L2-48V',
            etaMinutes: 30,
        });
        assert.ok(before.swapProbability > 0);
        assert.ok(before.alternatives.length > 0);
        engine.triggerScenario({ scenarioType: 'station_b_45m_story' }, 'network_ops_manager');
        const duringSurge = engine.querySwapAssurance({
            targetStationId: 'STN-02',
            compatibilityClass: 'PACK-L2-48V',
            etaMinutes: 45,
        });
        assert.ok(duringSurge.swapProbability < before.swapProbability);
        const stAAvailBefore = engine.stations[0].inventoryByClassAndState['PACK-L2-48V'].available;
        const res = engine.createDriverReservation('STN-01', 'PACK-L2-48V', 20);
        assert.equal(res.ok, true);
        assert.equal(engine.stations[0].inventoryByClassAndState['PACK-L2-48V'].available, stAAvailBefore - 1);
        assert.ok(engine.stations[0].inventoryByClassAndState['PACK-L2-48V'].reserved >= 1);
    });
    it('runs reproducible multi-seed baseline comparisons with sensitivity sweeps', () => {
        const report = runMultiSeedBenchmark({
            scenarioType: 'station_b_45m_story',
            seeds: [2027, 2028, 2029],
            horizonTicks: 8,
        });
        assert.equal(report.strategies.length, 4);
        const baselineA = report.strategies.find((s) => s.strategy === 'baseline_a');
        const swapwise = report.strategies.find((s) => s.strategy === 'swapwise');
        assert.ok(swapwise.metrics.stockoutRatePct.mean <= baselineA.metrics.stockoutRatePct.mean);
        assert.equal(swapwise.metrics.recommendationFeasibilityPct.mean, 100);
        assert.ok(report.sensitivity.demandMultiplier.length >= 3);
        assert.ok(report.limitationsAndFailureCases.length >= 3);
    });
    it('serves REST API endpoints and enforces RBAC 403 guards cleanly', async () => {
        const app = createSwapwiseApp();
        const server = await new Promise((resolve) => {
            const s = app.listen(0, '127.0.0.1', () => resolve(s));
        });
        try {
            const { port } = server.address();
            const base = `http://127.0.0.1:${port}`;
            const healthRes = await fetch(`${base}/api/health`);
            assert.equal(healthRes.status, 200);
            const healthJson = (await healthRes.json());
            assert.equal(healthJson.ok, true);
            assert.equal(healthJson.integrityPassed, true);
            // RBAC check: EV driver cannot inject scenario
            const forbiddenRes = await fetch(`${base}/api/simulation/scenario`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'x-swapwise-role': 'ev_driver' },
                body: JSON.stringify({ scenarioType: 'demand_surge', targetStationId: 'STN-02' }),
            });
            assert.equal(forbiddenRes.status, 403);
            // Ops manager triggers Station B 45m story
            const scenRes = await fetch(`${base}/api/simulation/scenario`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'x-swapwise-role': 'network_ops_manager' },
                body: JSON.stringify({ scenarioType: 'station_b_45m_story', targetStationId: 'STN-02' }),
            });
            assert.equal(scenRes.status, 200);
            const scenJson = (await scenRes.json());
            assert.equal(scenJson.state.integrity.passed, true);
            assert.ok(scenJson.state.recommendations.length > 0);
        }
        finally {
            await new Promise((resolve) => server.close(() => resolve()));
        }
    });
});
