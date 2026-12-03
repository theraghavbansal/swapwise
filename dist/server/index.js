import cors from 'cors';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateStationForecasts } from '../engine/demandForecast.js';
import { runMultiSeedBenchmark } from '../engine/experiments.js';
import { MODEL_VERSION, RULE_VERSION } from '../engine/orchestrator.js';
import { SwapwiseTwinEngine } from '../engine/simulator.js';
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const ROLE_PERMISSIONS = {
    network_ops_manager: {
        label: 'Network Operations Manager',
        canApproveTransfers: true,
        canApplyCharging: true,
        canManageInspections: true,
        canTriggerScenarios: true,
        canReserveSwap: true,
        canTuneWeights: true,
    },
    station_operator: {
        label: 'Station Operator / Partner',
        canApproveTransfers: false,
        canApplyCharging: true,
        canManageInspections: false,
        canTriggerScenarios: false,
        canReserveSwap: false,
        canTuneWeights: false,
    },
    maintenance_engineer: {
        label: 'Battery Maintenance Team',
        canApproveTransfers: false,
        canApplyCharging: false,
        canManageInspections: true,
        canTriggerScenarios: false,
        canReserveSwap: false,
        canTuneWeights: false,
    },
    ev_driver: {
        label: 'EV Driver (Swap Assurance)',
        canApproveTransfers: false,
        canApplyCharging: false,
        canManageInspections: false,
        canTriggerScenarios: false,
        canReserveSwap: true,
        canTuneWeights: false,
    },
    executive_admin: {
        label: 'Business Leadership / Admin',
        canApproveTransfers: true,
        canApplyCharging: true,
        canManageInspections: true,
        canTriggerScenarios: true,
        canReserveSwap: true,
        canTuneWeights: true,
    },
};
function parseRole(headerVal) {
    if (typeof headerVal === 'string' && headerVal in ROLE_PERMISSIONS) {
        return headerVal;
    }
    return 'network_ops_manager';
}
export function createSwapwiseApp() {
    const app = express();
    app.use(cors());
    app.use(express.json());
    const engine = new SwapwiseTwinEngine(2027);
    app.get('/api/health', (_req, res) => {
        res.json({
            ok: true,
            service: 'swapwise-twin-api',
            environment: 'SYNTHETIC_PROTOTYPE_ONLY',
            tick: engine.tick,
            seed: engine.seed,
            modelVersion: MODEL_VERSION,
            ruleVersion: RULE_VERSION,
            integrityPassed: engine.getIntegrityReport().passed,
        });
    });
    app.get('/api/state', (_req, res) => {
        res.json(engine.getStatePayload());
    });
    app.get('/api/assumptions', (_req, res) => {
        res.json({
            environmentDisclaimer: 'Synthetic 20-station, 320-battery simulation. Not connected to Battery Smart live production telemetry.',
            modelVersion: MODEL_VERSION,
            ruleVersion: RULE_VERSION,
            safetyRules: [
                'Never override Battery Management System (BMS) protections or hardware interlocks.',
                'Never recommend charging beyond pack-specific C-rate or thermal limit; auto-derate near thermal thresholds.',
                'Exclude inspection_hold, unavailable, and incompatible batteries from allocation and Swap Assurance.',
                'Treat anomaly indicators as review triggers for qualified personnel, never as safety certification.',
            ],
            rolePermissions: ROLE_PERMISSIONS,
            simulationParameters: {
                stations: 20,
                batteries: 320,
                tickMinutes: 15,
                serviceableSocPct: 90,
                nominalPackEnergyKwh: 3.2,
            },
        });
    });
    app.post('/api/simulation/step', (req, res) => {
        const steps = Math.max(1, Math.min(24, Number(req.body?.steps ?? 1)));
        engine.step(steps, 'manual_hitl');
        res.json({ ok: true, state: engine.getStatePayload() });
    });
    app.post('/api/simulation/reset', (req, res) => {
        const seed = Number(req.body?.seed ?? 2027);
        engine.reset(Number.isFinite(seed) ? seed : 2027);
        res.json({ ok: true, state: engine.getStatePayload() });
    });
    app.post('/api/simulation/restore', (req, res) => {
        const targetTick = Number(req.body?.tick);
        const restored = engine.restoreSnapshot(targetTick);
        if (!restored) {
            res.status(404).json({ ok: false, message: `Snapshot for tick ${targetTick} unavailable.` });
            return;
        }
        res.json({ ok: true, state: engine.getStatePayload() });
    });
    app.post('/api/simulation/scenario', (req, res) => {
        const role = parseRole(req.headers['x-swapwise-role']);
        if (!ROLE_PERMISSIONS[role].canTriggerScenarios) {
            res.status(403).json({
                ok: false,
                message: `Role ${ROLE_PERMISSIONS[role].label} is not authorised to inject network scenarios.`,
            });
            return;
        }
        const body = req.body;
        const outcome = engine.triggerScenario(body, role);
        res.json({ ok: true, message: outcome.message, state: engine.getStatePayload() });
    });
    app.post('/api/weights', (req, res) => {
        const role = parseRole(req.headers['x-swapwise-role']);
        if (!ROLE_PERMISSIONS[role].canTuneWeights) {
            res.status(403).json({
                ok: false,
                message: `Role ${ROLE_PERMISSIONS[role].label} cannot modify network optimisation weights.`,
            });
            return;
        }
        const w = req.body;
        engine.updateWeights({
            alphaShortage: Math.max(1, Math.min(40, Number(w.alphaShortage ?? 14))),
            betaTransfer: Math.max(1, Math.min(40, Number(w.betaTransfer ?? 10))),
            gammaCharging: Math.max(1, Math.min(40, Number(w.gammaCharging ?? 6))),
            deltaDegradation: Math.max(1, Math.min(40, Number(w.deltaDegradation ?? 8))),
        }, role);
        res.json({ ok: true, state: engine.getStatePayload() });
    });
    app.post('/api/recommendations/:id/decide', (req, res) => {
        const role = parseRole(req.headers['x-swapwise-role']);
        if (!ROLE_PERMISSIONS[role].canApproveTransfers) {
            res.status(403).json({
                ok: false,
                message: `RBAC Guard: ${ROLE_PERMISSIONS[role].label} cannot approve or dispatch network interventions.`,
            });
            return;
        }
        const id = req.params.id;
        const decision = (req.body?.decision ?? 'approve');
        const modifiedQuantity = req.body?.modifiedQuantity !== undefined ? Number(req.body.modifiedQuantity) : undefined;
        const note = typeof req.body?.note === 'string' ? req.body.note : undefined;
        const result = engine.decideRecommendation(id, decision, role, modifiedQuantity, note);
        if (!result.ok) {
            res.status(400).json({ ok: false, message: result.message });
            return;
        }
        res.json({ ok: true, message: result.message, state: engine.getStatePayload() });
    });
    app.post('/api/charging/:stationId/apply', (req, res) => {
        const role = parseRole(req.headers['x-swapwise-role']);
        if (!ROLE_PERMISSIONS[role].canApplyCharging) {
            res.status(403).json({
                ok: false,
                message: `RBAC Guard: ${ROLE_PERMISSIONS[role].label} cannot modify charger schedules.`,
            });
            return;
        }
        const result = engine.applyChargingPlanForStation(req.params.stationId, role);
        if (!result.ok) {
            res.status(400).json(result);
            return;
        }
        res.json({ ok: true, message: result.message, state: engine.getStatePayload() });
    });
    app.post('/api/batteries/:batteryId/inspection', (req, res) => {
        const role = parseRole(req.headers['x-swapwise-role']);
        if (!ROLE_PERMISSIONS[role].canManageInspections) {
            res.status(403).json({
                ok: false,
                message: `RBAC Guard: ${ROLE_PERMISSIONS[role].label} cannot manage battery inspection holds.`,
            });
            return;
        }
        const action = (req.body?.action ?? 'place_hold');
        const note = String(req.body?.note ?? '');
        const result = engine.toggleBatteryInspectionHold(req.params.batteryId, action, role, note);
        if (!result.ok) {
            res.status(400).json(result);
            return;
        }
        res.json({ ok: true, message: result.message, state: engine.getStatePayload() });
    });
    app.post('/api/swap-assurance/query', (req, res) => {
        const targetStationId = String(req.body?.targetStationId ?? 'STN-02');
        const compatibilityClass = (req.body?.compatibilityClass ?? 'PACK-L2-48V');
        const etaMinutes = Math.max(5, Math.min(120, Number(req.body?.etaMinutes ?? 30)));
        const result = engine.querySwapAssurance({
            targetStationId,
            compatibilityClass,
            etaMinutes,
        });
        res.json({ ok: true, assurance: result });
    });
    app.post('/api/swap-assurance/reserve', (req, res) => {
        const role = parseRole(req.headers['x-swapwise-role']);
        if (!ROLE_PERMISSIONS[role].canReserveSwap) {
            res.status(403).json({
                ok: false,
                message: `RBAC Guard: ${ROLE_PERMISSIONS[role].label} cannot place driver swap reservations.`,
            });
            return;
        }
        const stationId = String(req.body?.stationId ?? 'STN-02');
        const compatibilityClass = (req.body?.compatibilityClass ?? 'PACK-L2-48V');
        const etaMinutes = Math.max(5, Math.min(120, Number(req.body?.etaMinutes ?? 30)));
        const result = engine.createDriverReservation(stationId, compatibilityClass, etaMinutes);
        if (!result.ok) {
            res.status(400).json(result);
            return;
        }
        res.json({
            ok: true,
            message: result.message,
            reservation: result.reservation,
            state: engine.getStatePayload(),
        });
    });
    app.get('/api/forecast/evaluate', (req, res) => {
        const stationId = typeof req.query.stationId === 'string' ? req.query.stationId : 'STN-02';
        const regime = (typeof req.query.regime === 'string' ? req.query.regime : 'all');
        const station = engine.stations.find((s) => s.stationId === stationId) ?? engine.stations[0];
        res.json({ ok: true, evaluation: evaluateStationForecasts(station, regime) });
    });
    app.post('/api/experiments/run', (req, res) => {
        const scenarioType = (req.body?.scenarioType ?? 'station_b_45m_story');
        const seeds = Array.isArray(req.body?.seeds)
            ? req.body.seeds.map(Number).filter(Number.isFinite).slice(0, 8)
            : [2027, 2028, 2029, 2030, 2031];
        const horizonTicks = Math.max(4, Math.min(16, Number(req.body?.horizonTicks ?? 10)));
        const report = runMultiSeedBenchmark({
            scenarioType,
            seeds: seeds.length > 0 ? seeds : [2027, 2028, 2029],
            horizonTicks,
        });
        res.json({ ok: true, report });
    });
    // Serve production Vite bundle if built
    const clientDistDir = path.resolve(__dirname, '../client');
    if (fs.existsSync(clientDistDir)) {
        app.use(express.static(clientDistDir));
        app.get('/{*path}', (_req, res) => {
            res.sendFile(path.join(clientDistDir, 'index.html'));
        });
    }
    return app;
}
const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isMain) {
    const port = Number(process.env.PORT ?? 3001);
    const app = createSwapwiseApp();
    app.listen(port, () => {
        console.log(`SWAPWISE Twin API listening on http://localhost:${port}`);
    });
}
