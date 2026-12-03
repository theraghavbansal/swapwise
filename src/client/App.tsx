import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Battery,
  Compass,
  FileCheck,
  FlaskConical,
  LayoutDashboard,
  Map as MapIcon,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Sliders,
  StepForward,
  TrendingUp,
  Zap,
} from 'lucide-react';
import type {
  CompatibilityClass,
  NetworkStatePayload,
  OptimizationWeights,
  ScenarioTriggerRequest,
  UserRole,
} from '../shared/types.js';
import { api, setApiRole } from './api.js';
import {
  LiveMapScreen,
  OverviewScreen,
  type ScreenId,
} from './screens/OverviewAndMapScreens.js';
import {
  DemandIntelligenceScreen,
  ChargingOptimiserScreen,
  NetworkOptimiserScreen,
} from './screens/PredictionAndOptimiserScreens.js';
import {
  AnalyticsScreen,
  AuditSettingsScreen,
  SimulationLabScreen,
} from './screens/SimulationAnalyticsAuditScreens.js';
import { BatteriesScreen, StationsScreen } from './screens/StationsAndBatteriesScreens.js';
import {
  IncidentCentreScreen,
  SwapAssuranceScreen,
} from './screens/SwapAssuranceAndIncidentsScreens.js';

const NAV_GROUPS: Array<{
  heading: string;
  items: Array<{ id: ScreenId; label: string; icon: React.ReactNode }>;
}> = [
  {
    heading: 'Command & Topology',
    items: [
      { id: 'overview', label: 'Overview', icon: <LayoutDashboard className="h-4 w-4" /> },
      { id: 'map', label: 'Live Map', icon: <MapIcon className="h-4 w-4" /> },
      { id: 'stations', label: 'Stations', icon: <Compass className="h-4 w-4" /> },
      { id: 'batteries', label: 'Batteries', icon: <Battery className="h-4 w-4" /> },
    ],
  },
  {
    heading: 'Intelligence & Optimisers',
    items: [
      { id: 'demand', label: 'Demand Intelligence', icon: <TrendingUp className="h-4 w-4" /> },
      { id: 'charging', label: 'Charging Optimiser', icon: <Zap className="h-4 w-4" /> },
      { id: 'optimiser', label: 'Network Optimiser', icon: <Sliders className="h-4 w-4" /> },
      { id: 'assurance', label: 'Swap Assurance', icon: <ShieldCheck className="h-4 w-4" /> },
    ],
  },
  {
    heading: 'Operations & Validation',
    items: [
      { id: 'incidents', label: 'Incident Centre', icon: <AlertTriangle className="h-4 w-4" /> },
      { id: 'simulation', label: 'Simulation Lab', icon: <FlaskConical className="h-4 w-4" /> },
      { id: 'analytics', label: 'Analytics', icon: <BarChart3 className="h-4 w-4" /> },
      { id: 'audit', label: 'Audit & Settings', icon: <FileCheck className="h-4 w-4" /> },
    ],
  },
];

export function App() {
  const [state, setState] = useState<NetworkStatePayload | null>(null);
  const [screen, setScreen] = useState<ScreenId>('overview');
  const [selectedStationId, setSelectedStationId] = useState<string>('STN-02');
  const [activeRole, setActiveRole] = useState<UserRole>('network_ops_manager');
  const [autoPlay, setAutoPlay] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const showToast = useCallback((kind: 'ok' | 'err', text: string) => {
    setToast({ kind, text });
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  }, []);

  const refreshState = useCallback(async () => {
    try {
      const payload = await api.getState();
      setState(payload);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to load twin state');
    }
  }, [showToast]);

  useEffect(() => {
    refreshState();
  }, [refreshState]);

  const handleRoleChange = (role: UserRole) => {
    setActiveRole(role);
    setApiRole(role);
    showToast('ok', `Switched active RBAC role to ${role.replace(/_/g, ' ')}`);
  };

  const handleStep = useCallback(
    async (steps = 1) => {
      setBusy(true);
      try {
        const res = await api.stepSimulation(steps);
        setState(res.state);
      } catch (err) {
        showToast('err', err instanceof Error ? err.message : 'Simulation step failed');
      } finally {
        setBusy(false);
      }
    },
    [showToast],
  );

  useEffect(() => {
    if (!autoPlay) return;
    const timer = setInterval(() => {
      handleStep(1);
    }, 3200);
    return () => clearInterval(timer);
  }, [autoPlay, handleStep]);

  const handleReset = async (seed = 2027) => {
    setAutoPlay(false);
    setBusy(true);
    try {
      const res = await api.resetSimulation(seed);
      setState(res.state);
      showToast('ok', `Twin cleanly reset to Seed #${seed}`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Reset failed');
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreTick = async (tick: number) => {
    setBusy(true);
    try {
      const res = await api.restoreSnapshot(tick);
      setState(res.state);
      showToast('ok', `Restored replay snapshot at Tick #${tick}`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Restore failed');
    } finally {
      setBusy(false);
    }
  };

  const handleTriggerScenario = async (req: ScenarioTriggerRequest) => {
    setBusy(true);
    try {
      const res = await api.triggerScenario(req);
      setState(res.state);
      showToast('ok', res.message);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Scenario failed');
    } finally {
      setBusy(false);
    }
  };

  const handleDecideRec = async (
    recId: string,
    decision: 'approve' | 'modify' | 'reject',
    modifiedQuantity?: number,
    note?: string,
  ) => {
    setBusy(true);
    try {
      const res = await api.decideRecommendation(recId, decision, modifiedQuantity, note);
      setState(res.state);
      showToast('ok', res.message);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Decision blocked');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateWeights = async (w: OptimizationWeights) => {
    setBusy(true);
    try {
      const res = await api.updateWeights(w);
      setState(res.state);
      showToast('ok', 'Re-solved network allocations with updated weights');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Weight update blocked');
    } finally {
      setBusy(false);
    }
  };

  const handleApplyCharging = async (stationId: string) => {
    setBusy(true);
    try {
      const res = await api.applyChargingSchedule(stationId);
      setState(res.state);
      showToast('ok', res.message);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Charging update blocked');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleInspection = async (
    batteryId: string,
    action: 'place_hold' | 'clear_hold',
    note: string,
  ) => {
    setBusy(true);
    try {
      const res = await api.toggleBatteryInspection(batteryId, action, note);
      setState(res.state);
      showToast('ok', res.message);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Inspection update blocked');
    } finally {
      setBusy(false);
    }
  };

  const handleReserveSwap = async (
    stationId: string,
    compClass: CompatibilityClass,
    etaMinutes: number,
  ) => {
    setBusy(true);
    try {
      const res = await api.reserveSwap(stationId, compClass, etaMinutes);
      setState(res.state);
      showToast('ok', res.message);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Reservation failed');
    } finally {
      setBusy(false);
    }
  };

  if (!state) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#060B16] text-slate-300">
        <div className="space-y-2 text-center">
          <Activity className="mx-auto h-7 w-7 animate-pulse text-sky-400" />
          <div className="font-mono text-xs tracking-wider uppercase">
            Bootstrapping SWAPWISE Synthetic Digital Twin...
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-[#060B16] text-slate-100">
      {/* Left Enterprise Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-[#182540] bg-[#080E1D] lg:flex">
        <div className="border-b border-[#182540] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-500 font-mono text-sm font-black text-slate-950">
              SW
            </div>
            <div>
              <div className="text-sm font-bold tracking-tight text-slate-50">SWAPWISE</div>
              <div className="text-[10px] font-medium tracking-wider text-sky-400 uppercase">
                Intelligence Layer
              </div>
            </div>
          </div>
          <div className="mt-3 rounded border border-sky-500/25 bg-sky-500/10 px-2 py-1 font-mono text-[9.5px] text-sky-300">
            {state.meta.environmentLabel}
          </div>
        </div>

        <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
          {NAV_GROUPS.map((group) => (
            <div key={group.heading}>
              <div className="mb-1.5 px-2.5 text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
                {group.heading}
              </div>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const active = screen === item.id;
                  const badgeCount =
                    item.id === 'incidents' && state.overview.pendingApprovalsCount > 0
                      ? state.overview.pendingApprovalsCount
                      : null;
                  return (
                    <button
                      key={item.id}
                      onClick={() => setScreen(item.id)}
                      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs font-medium transition ${
                        active
                          ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
                          : 'text-slate-400 hover:bg-[#0E182E] hover:text-slate-100 border border-transparent'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        {item.icon}
                        {item.label}
                      </span>
                      {badgeCount !== null && (
                        <span className="rounded-full bg-amber-500 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-950">
                          {badgeCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="border-t border-[#182540] p-3 text-[11px] text-slate-500">
          <div className="font-mono text-slate-400">Model: {state.meta.modelVersion}</div>
          <div>Seed #{state.meta.seed} · 20 Stations · 320 Packs</div>
        </div>
      </aside>

      {/* Main Content Workspace */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Global Command Bar */}
        <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-[#182540] bg-[#080E1D]/95 px-4 py-2.5 backdrop-blur">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="rounded-md border border-[#1E2D4A] bg-[#0D172D] px-2.5 py-1 font-mono text-xs font-semibold text-sky-300">
              {state.meta.timeOfDayLabel} · Tick #{state.meta.tick}
            </span>
            <span
              className={`rounded-md border px-2 py-1 font-mono text-[11px] font-semibold ${
                state.integrity.passed
                  ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                  : 'border-rose-500/40 bg-rose-500/15 text-rose-300'
              }`}
            >
              INVARIANT: {state.integrity.passed ? '320/320 OK' : 'VIOLATION'}
            </span>
            {/* Mobile quick screen switcher */}
            <select
              value={screen}
              onChange={(e) => setScreen(e.target.value as ScreenId)}
              className="rounded-md border border-[#1E2D4A] bg-[#0B1324] px-2 py-1 text-xs text-slate-200 lg:hidden"
            >
              {NAV_GROUPS.flatMap((g) => g.items).map((it) => (
                <option key={it.id} value={it.id}>
                  {it.label}
                </option>
              ))}
            </select>
          </div>

          {/* Simulation Transport & Role Switcher */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center rounded-lg border border-[#1E2D4A] bg-[#0B1324] p-0.5">
              <button
                disabled={busy}
                onClick={() => handleStep(1)}
                className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-[#13203B]"
                title="Advance simulation 15 minutes"
              >
                <StepForward className="h-3.5 w-3.5 text-sky-400" /> +15m
              </button>
              <button
                onClick={() => setAutoPlay((p) => !p)}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium ${
                  autoPlay ? 'bg-sky-500 text-slate-950 font-semibold' : 'text-slate-200 hover:bg-[#13203B]'
                }`}
              >
                {autoPlay ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 text-emerald-400" />}
                {autoPlay ? 'Pause' : 'Play'}
              </button>
              <button
                disabled={busy}
                onClick={() => handleReset(2027)}
                className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs text-slate-400 hover:bg-[#13203B] hover:text-slate-100"
                title="Reset deterministic clean state"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Reset
              </button>
            </div>

            <select
              value={activeRole}
              onChange={(e) => handleRoleChange(e.target.value as UserRole)}
              className="rounded-lg border border-[#24375A] bg-[#0D172D] px-2.5 py-1.5 text-xs font-medium text-sky-200"
              aria-label="Active RBAC Role"
            >
              <option value="network_ops_manager">Role: Network Ops Manager</option>
              <option value="station_operator">Role: Station Partner</option>
              <option value="maintenance_engineer">Role: Maintenance Engineer</option>
              <option value="ev_driver">Role: EV Driver</option>
              <option value="executive_admin">Role: Leadership / Admin</option>
            </select>
          </div>
        </header>

        {toast && (
          <div className="mx-5 mt-3">
            <div
              className={`rounded-lg border px-3.5 py-2 text-xs font-medium ${
                toast.kind === 'ok'
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                  : 'border-rose-500/40 bg-rose-500/15 text-rose-200'
              }`}
            >
              {toast.text}
            </div>
          </div>
        )}

        <main className="flex-1 p-5">
          {screen === 'overview' && (
            <OverviewScreen
              state={state}
              onNavigate={setScreen}
              onSelectStation={setSelectedStationId}
              onTriggerDemoStory={() =>
                handleTriggerScenario({ scenarioType: 'station_b_45m_story', targetStationId: 'STN-02' })
              }
              onQuickApprove={(id) => handleDecideRec(id, 'approve')}
              busy={busy}
            />
          )}
          {screen === 'map' && (
            <LiveMapScreen
              state={state}
              selectedStationId={selectedStationId}
              onSelectStation={setSelectedStationId}
              onNavigate={setScreen}
            />
          )}
          {screen === 'stations' && (
            <StationsScreen
              state={state}
              selectedStationId={selectedStationId}
              onSelectStation={setSelectedStationId}
            />
          )}
          {screen === 'batteries' && (
            <BatteriesScreen
              state={state}
              activeRole={activeRole}
              onToggleInspection={handleToggleInspection}
              busy={busy}
            />
          )}
          {screen === 'demand' && (
            <DemandIntelligenceScreen
              state={state}
              selectedStationId={selectedStationId}
              onSelectStation={setSelectedStationId}
            />
          )}
          {screen === 'charging' && (
            <ChargingOptimiserScreen
              state={state}
              selectedStationId={selectedStationId}
              onSelectStation={setSelectedStationId}
              onApplySchedule={handleApplyCharging}
              activeRole={activeRole}
              busy={busy}
            />
          )}
          {screen === 'optimiser' && (
            <NetworkOptimiserScreen
              state={state}
              onUpdateWeights={handleUpdateWeights}
              onDecideRec={(id, dec) => handleDecideRec(id, dec)}
              activeRole={activeRole}
              busy={busy}
            />
          )}
          {screen === 'assurance' && (
            <SwapAssuranceScreen
              state={state}
              selectedStationId={selectedStationId}
              onSelectStation={setSelectedStationId}
              onReserveSwap={handleReserveSwap}
              activeRole={activeRole}
              busy={busy}
            />
          )}
          {screen === 'incidents' && (
            <IncidentCentreScreen
              state={state}
              onDecide={handleDecideRec}
              activeRole={activeRole}
              busy={busy}
            />
          )}
          {screen === 'simulation' && (
            <SimulationLabScreen
              state={state}
              onTriggerScenario={handleTriggerScenario}
              onStep={handleStep}
              onReset={handleReset}
              onRestoreTick={handleRestoreTick}
              activeRole={activeRole}
              busy={busy}
            />
          )}
          {screen === 'analytics' && <AnalyticsScreen state={state} />}
          {screen === 'audit' && (
            <AuditSettingsScreen
              state={state}
              activeRole={activeRole}
              onSelectRole={handleRoleChange}
            />
          )}
        </main>
      </div>
    </div>
  );
}

export default App;
