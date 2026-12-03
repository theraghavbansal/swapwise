import React, { useState } from 'react';
import {
  AlertOctagon,
  BarChart3,
  Flame,
  FlaskConical,
  History,
  Lock,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Truck,
  ZapOff,
} from 'lucide-react';
import type {
  BenchmarkExperimentReport,
  NetworkStatePayload,
  ScenarioTriggerRequest,
  ScenarioType,
  UserRole,
} from '../../shared/types.js';
import { api } from '../api.js';
import { BenchmarkGroupedChart, Panel } from '../components/UiPrimitives.js';

const SCENARIO_CATALOG: Array<{
  type: ScenarioType;
  title: string;
  stress: string;
  measures: string;
  icon: React.ReactNode;
}> = [
  {
    type: 'station_b_45m_story',
    title: 'Signature Demo: Station B Short in 45m',
    stress: 'Demand surge (+135%) + 2 chargers offline at Station B',
    measures: 'Forecast horizon, Station A→B transfer, Swap Assurance delta',
    icon: <Sparkles className="h-4 w-4 text-sky-400" />,
  },
  {
    type: 'demand_surge',
    title: 'Demand Surge',
    stress: 'Local swap requests spike at selected station',
    measures: 'Stockouts, waiting time, CUSUM forecast response',
    icon: <Flame className="h-4 w-4 text-amber-400" />,
  },
  {
    type: 'charger_failure',
    title: 'Charger Unit Failure',
    stress: 'Multiple charger slots drop offline at station',
    measures: 'Recovery time, feeder rerouting & unmet demand',
    icon: <ZapOff className="h-4 w-4 text-rose-400" />,
  },
  {
    type: 'battery_removal',
    title: 'Battery Inspection Removal',
    stress: 'Batch of packs placed on inspection_hold',
    measures: 'Resilience & exclusion from serviceable allocation',
    icon: <AlertOctagon className="h-4 w-4 text-rose-400" />,
  },
  {
    type: 'station_closure',
    title: 'Station Closure',
    stress: 'Station offline; demand diverts to neighbours',
    measures: 'Spillover load shifting & Swap Assurance alternatives',
    icon: <Lock className="h-4 w-4 text-amber-400" />,
  },
  {
    type: 'transport_disruption',
    title: 'Transport Corridor Disruption',
    stress: 'Transfer link blocked or capacity restricted',
    measures: 'Constraint rejection trace & alternate routing',
    icon: <Truck className="h-4 w-4 text-sky-400" />,
  },
  {
    type: 'demand_shift',
    title: 'Cross-Zone Demand Shift',
    stress: 'Demand shifts dynamically to secondary zone',
    measures: 'Forecast adaptation & reserve-safe redistribution',
    icon: <FlaskConical className="h-4 w-4 text-emerald-400" />,
  },
];

export function SimulationLabScreen({
  state,
  onTriggerScenario,
  onStep,
  onReset,
  onRestoreTick,
  activeRole,
  busy,
}: {
  state: NetworkStatePayload;
  onTriggerScenario: (req: ScenarioTriggerRequest) => void;
  onStep: (steps: number) => void;
  onReset: (seed: number) => void;
  onRestoreTick: (tick: number) => void;
  activeRole: UserRole;
  busy: boolean;
}) {
  const [targetStationId, setTargetStationId] = useState('STN-02');
  const [secondaryStationId, setSecondaryStationId] = useState('STN-03');
  const [severity, setSeverity] = useState<'moderate' | 'severe'>('severe');
  const [customSeed, setCustomSeed] = useState<number>(state.meta.seed);

  const canTrigger = activeRole === 'network_ops_manager' || activeRole === 'executive_admin';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">
            Simulation Lab & Reproducible Counterfactual Sandbox
          </h2>
          <p className="text-xs text-slate-400">
            Inject all 6 disruption stress scenarios, inspect Do-Nothing vs SWAPWISE counterfactuals, and replay snapshots
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="number"
            value={customSeed}
            onChange={(e) => setCustomSeed(Number(e.target.value))}
            className="w-24 rounded-lg border border-[#1E2D4A] bg-[#0B1324] px-2.5 py-1.5 font-mono text-xs text-slate-100"
            title="Deterministic Random Seed"
          />
          <button
            disabled={busy}
            onClick={() => onReset(customSeed)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#24375A] bg-[#101C34] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-sky-400"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Reset Clean Seed
          </button>
        </div>
      </div>

      {/* Scenario Parameters */}
      <Panel
        title="Scenario Configuration Controls"
        subtitle="Select target station, severity, and time-advance horizon"
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
          <div>
            <label className="block text-[11px] text-slate-400 uppercase">Primary Target Station</label>
            <select
              value={targetStationId}
              onChange={(e) => setTargetStationId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#1E2D4A] bg-[#070D1B] px-2.5 py-1.5 text-xs text-slate-100"
            >
              {state.stations.map((s) => (
                <option key={s.stationId} value={s.stationId}>
                  {s.code} · {s.name.split('·')[1]?.trim()}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 uppercase">Secondary Station (Shift)</label>
            <select
              value={secondaryStationId}
              onChange={(e) => setSecondaryStationId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#1E2D4A] bg-[#070D1B] px-2.5 py-1.5 text-xs text-slate-100"
            >
              {state.stations.map((s) => (
                <option key={s.stationId} value={s.stationId}>
                  {s.code} · {s.name.split('·')[1]?.trim()}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 uppercase">Stress Severity</label>
            <select
              value={severity}
              onChange={(e) => setSeverity(e.target.value as 'moderate' | 'severe')}
              className="mt-1 w-full rounded-lg border border-[#1E2D4A] bg-[#070D1B] px-2.5 py-1.5 text-xs text-slate-100"
            >
              <option value="moderate">Moderate (+95%)</option>
              <option value="severe">Severe (+160%)</option>
            </select>
          </div>
          <div className="flex items-end gap-2">
            <button
              disabled={busy}
              onClick={() => onStep(1)}
              className="flex-1 rounded-lg border border-sky-500/40 bg-sky-500/15 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/25"
            >
              Step +15m
            </button>
            <button
              disabled={busy}
              onClick={() => onStep(4)}
              className="flex-1 rounded-lg bg-sky-500 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400"
            >
              Step +60m
            </button>
          </div>
        </div>

        {!canTrigger && (
          <div className="mt-3 rounded border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            RBAC Guard: Switch active role to Network Ops Manager or Executive Admin in the header to trigger scenarios.
          </div>
        )}
      </Panel>

      {/* 6 Required Scenarios + Signature Story */}
      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
        {SCENARIO_CATALOG.map((item) => (
          <div
            key={item.type}
            className="flex flex-col justify-between rounded-xl border border-[#1E2D4A] bg-[#0B1324] p-4 transition hover:border-sky-400/50"
          >
            <div>
              <div className="flex items-center gap-2 font-semibold text-slate-100 text-sm">
                {item.icon}
                {item.title}
              </div>
              <p className="mt-1.5 text-xs text-slate-300">
                <strong className="text-slate-400">Stress:</strong> {item.stress}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                <strong>Measured:</strong> {item.measures}
              </p>
            </div>
            <button
              disabled={busy || !canTrigger}
              onClick={() =>
                onTriggerScenario({
                  scenarioType: item.type,
                  targetStationId,
                  secondaryStationId,
                  severity,
                })
              }
              className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-500 hover:text-slate-950 disabled:opacity-40"
            >
              <Play className="h-3.5 w-3.5" /> Inject Disruption Scenario
            </button>
          </div>
        ))}
      </div>

      {/* Snapshot Replay Scrubber */}
      <Panel
        title="Deterministic Snapshot History & Replay"
        subtitle="Jump cleanly back to any previously recorded simulation tick to compare alternative decisions"
      >
        <div className="flex flex-wrap gap-2">
          {state.historyTimeline.slice(-14).map((snap) => (
            <button
              key={snap.tick}
              disabled={busy || snap.tick === state.meta.tick}
              onClick={() => onRestoreTick(snap.tick)}
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-xs transition ${
                snap.tick === state.meta.tick
                  ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                  : 'border-[#1E2D4A] bg-[#080F20] text-slate-300 hover:border-sky-400/50'
              }`}
            >
              <History className="h-3 w-3" />
              Tick {snap.tick} ({snap.stockoutRatePct}% miss)
            </button>
          ))}
        </div>
      </Panel>
    </div>
  );
}

export function AnalyticsScreen({ state }: { state: NetworkStatePayload }) {
  const [scenarioType, setScenarioType] = useState<ScenarioType>('station_b_45m_story');
  const [seedsInput, setSeedsInput] = useState('2027,2028,2029,2030,2031');
  const [horizonTicks, setHorizonTicks] = useState(10);
  const [report, setReport] = useState<BenchmarkExperimentReport | null>(null);
  const [running, setRunning] = useState(false);

  const runExperiments = async () => {
    setRunning(true);
    try {
      const seeds = seedsInput
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isFinite(n));
      const res = await api.runBenchmarkExperiment(scenarioType, seeds, horizonTicks);
      setReport(res.report);
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">
            Validation & Multi-Seed Baseline Benchmarks
          </h2>
          <p className="text-xs text-slate-400">
            Compare Baseline A, Baseline B, Baseline C, and SWAPWISE under identical conditions & multiple random seeds
          </p>
        </div>
      </div>

      <Panel
        title="Reproducible Experiment Runner"
        subtitle="Executes full twin rollouts across all 4 strategies with sensitivity sweeps and transparent failure disclosure"
        rightAction={
          <button
            disabled={running}
            onClick={runExperiments}
            className="inline-flex items-center gap-2 rounded-lg bg-sky-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
          >
            <BarChart3 className="h-4 w-4" />
            {running ? 'Running Multi-Seed Sweep...' : 'Run Multi-Seed Benchmark'}
          </button>
        }
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div>
            <label className="block text-[11px] text-slate-400 uppercase">Benchmark Scenario</label>
            <select
              value={scenarioType}
              onChange={(e) => setScenarioType(e.target.value as ScenarioType)}
              className="mt-1 w-full rounded-lg border border-[#1E2D4A] bg-[#070D1B] px-2.5 py-1.5 text-xs text-slate-100"
            >
              {SCENARIO_CATALOG.map((c) => (
                <option key={c.type} value={c.type}>
                  {c.title}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 uppercase">Random Seeds (comma-separated)</label>
            <input
              value={seedsInput}
              onChange={(e) => setSeedsInput(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#1E2D4A] bg-[#070D1B] px-2.5 py-1.5 font-mono text-xs text-slate-100"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 uppercase">Horizon (15-min Ticks)</label>
            <input
              type="number"
              min={4}
              max={16}
              value={horizonTicks}
              onChange={(e) => setHorizonTicks(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-[#1E2D4A] bg-[#070D1B] px-2.5 py-1.5 font-mono text-xs text-slate-100"
            />
          </div>
        </div>
      </Panel>

      {report ? (
        <>
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <Panel
              title="Simulated Stockout Rate (Mean ± Std across Seeds)"
              subtitle={`Lower is better · ${report.seeds.length} seeds × ${report.horizonTicks} ticks`}
            >
              <BenchmarkGroupedChart
                unit="%"
                items={report.strategies.map((s) => ({
                  label: s.strategy.replace('_', ' ').toUpperCase(),
                  value: s.metrics.stockoutRatePct.mean,
                  std: s.metrics.stockoutRatePct.std,
                  color: s.strategy === 'swapwise' ? '#10B981' : s.strategy === 'baseline_a' ? '#F43F5E' : '#F59E0B',
                }))}
              />
            </Panel>
            <Panel
              title="Average Driver Wait Time (Minutes)"
              subtitle="Lower is better · identical arrival sequences across strategies"
            >
              <BenchmarkGroupedChart
                unit="m"
                items={report.strategies.map((s) => ({
                  label: s.strategy.replace('_', ' ').toUpperCase(),
                  value: s.metrics.avgWaitMinutes.mean,
                  std: s.metrics.avgWaitMinutes.std,
                  color: s.strategy === 'swapwise' ? '#38BDF8' : '#64748B',
                }))}
              />
            </Panel>
          </div>

          <Panel
            title="Full 11-Metric Comparative Evaluation Table (Mean ± Std)"
            subtitle="Measured directly from reproducible simulation runs — zero preselected claims"
          >
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#1A2742] text-[10px] text-slate-400 uppercase">
                    <th className="py-2 pr-3">Strategy</th>
                    <th className="px-2 py-2 text-right">Stockout %</th>
                    <th className="px-2 py-2 text-right">Swap Rate %</th>
                    <th className="px-2 py-2 text-right">Wait (m)</th>
                    <th className="px-2 py-2 text-right">Transfer km</th>
                    <th className="px-2 py-2 text-right">Chg Util %</th>
                    <th className="px-2 py-2 text-right">Bat Util %</th>
                    <th className="px-2 py-2 text-right">Forecast MAE</th>
                    <th className="pl-2 py-2 text-right">Feasible %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#131F36] font-mono">
                  {report.strategies.map((row) => (
                    <tr
                      key={row.strategy}
                      className={row.strategy === 'swapwise' ? 'bg-emerald-500/10' : ''}
                    >
                      <td className="py-2.5 pr-3 font-sans">
                        <div className="font-semibold text-slate-100">{row.label}</div>
                        <div className="text-[11px] text-slate-400">{row.description}</div>
                      </td>
                      <td className="px-2 py-2.5 text-right text-rose-300">
                        {row.metrics.stockoutRatePct.mean} ± {row.metrics.stockoutRatePct.std}
                      </td>
                      <td className="px-2 py-2.5 text-right text-emerald-300">
                        {row.metrics.successfulSwapRatePct.mean}
                      </td>
                      <td className="px-2 py-2.5 text-right">{row.metrics.avgWaitMinutes.mean}</td>
                      <td className="px-2 py-2.5 text-right">{row.metrics.transferDistanceKm.mean}</td>
                      <td className="px-2 py-2.5 text-right">{row.metrics.chargingUtilizationPct.mean}%</td>
                      <td className="px-2 py-2.5 text-right">{row.metrics.batteryUtilizationPct.mean}%</td>
                      <td className="px-2 py-2.5 text-right">{row.metrics.forecastMae.mean}</td>
                      <td className="pl-2 py-2.5 text-right text-sky-300">
                        {row.metrics.recommendationFeasibilityPct.mean}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>

          {/* Sensitivity Analysis & Honest Limitations */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <Panel
              title="Sensitivity Analysis (Demand, Reserve Floor, Transfer Penalty β)"
              subtitle="Tests how SWAPWISE behaves under extreme network stress and conservative reserve policies"
            >
              <div className="space-y-3 text-xs">
                {[
                  { name: 'Demand Intensity Sweep', pts: report.sensitivity.demandMultiplier },
                  { name: 'Safety Reserve Floor Sweep', pts: report.sensitivity.reserveFloor },
                  { name: 'Transfer Cost Penalty β Sweep', pts: report.sensitivity.transferCostMultiplier },
                ].map((group) => (
                  <div key={group.name} className="rounded-lg border border-[#1A2742] bg-[#080F20] p-3">
                    <div className="mb-2 font-semibold text-slate-200">{group.name}</div>
                    <div className="grid grid-cols-2 gap-2 font-mono text-[11px] sm:grid-cols-4">
                      {group.pts.map((p) => (
                        <div key={p.parameterLabel} className="rounded bg-[#060B16] p-2">
                          <div className="text-slate-400">{p.parameterLabel}</div>
                          <div className="text-rose-300">BL-A: {p.baselineAStockoutPct}%</div>
                          <div className="text-emerald-300">SW: {p.swapwiseStockoutPct}%</div>
                          <div className="text-sky-300">{p.swapwiseTransferKm} km</div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </Panel>

            <Panel
              title="Published Limitations, Assumptions & Edge Cases"
              subtitle="Claims discipline: synthetic outcomes are clearly separated from live commercial impact"
            >
              <ul className="space-y-2 text-xs text-slate-300">
                {report.limitationsAndFailureCases.map((lim, i) => (
                  <li key={i} className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-2.5">
                    {lim}
                  </li>
                ))}
              </ul>
            </Panel>
          </div>
        </>
      ) : (
        <Panel>
          <div className="py-6 text-center text-xs text-slate-400">
            Click <strong className="text-sky-300">Run Multi-Seed Benchmark</strong> above to execute a deterministic 5-seed evaluation across Baseline A, B, C, and SWAPWISE (~0.4s). Current live tick stockout rate: <span className="font-mono text-slate-200">{state.overview.stockoutRatePct}%</span>.
          </div>
        </Panel>
      )}
    </div>
  );
}

export function AuditSettingsScreen({
  state,
  activeRole,
  onSelectRole,
}: {
  state: NetworkStatePayload;
  activeRole: UserRole;
  onSelectRole: (r: UserRole) => void;
}) {
  const [catFilter, setCatFilter] = useState<string>('all');
  const entries = state.auditLog.filter((e) => catFilter === 'all' || e.category === catFilter);

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold text-slate-100">
          Audit Ledger, RBAC Governance & Synthetic Assumptions
        </h2>
        <p className="text-xs text-slate-400">
          Role-based access controls, invariant verification, provenance tracking, and safety boundaries
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <Panel
          className="lg:col-span-5"
          title="RBAC Role Matrix & Active Session Role"
          subtitle="API enforces least-privilege permissions on transfers, charging, inspections, and reservations"
        >
          <div className="space-y-2 text-xs">
            {(
              [
                ['network_ops_manager', 'Network Ops Manager', 'Full approval, weight tuning, scenarios, reservations'],
                ['station_operator', 'Station Partner', 'Apply station charging priority schedules; read-only transfers'],
                ['maintenance_engineer', 'Maintenance Engineer', 'Place/clear inspection holds; read-only operations'],
                ['ev_driver', 'EV Driver', 'Query Swap Assurance & confirm reservations only'],
                ['executive_admin', 'Leadership / Admin', 'Full audit visibility & governance permissions'],
              ] as const
            ).map(([roleId, title, perms]) => (
              <div
                key={roleId}
                onClick={() => onSelectRole(roleId)}
                className={`cursor-pointer rounded-lg border p-3 transition ${
                  activeRole === roleId
                    ? 'border-sky-400 bg-sky-500/15'
                    : 'border-[#1E2D4A] bg-[#080F20] hover:border-[#2C426B]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-100">{title}</span>
                  {activeRole === roleId && (
                    <span className="rounded bg-sky-500 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-950">
                      ACTIVE
                    </span>
                  )}
                </div>
                <div className="mt-1 text-[11px] text-slate-400">{perms}</div>
              </div>
            ))}
          </div>
        </Panel>

        <Panel
          className="lg:col-span-7"
          title="Live Data Integrity & Safety Governance Report"
          subtitle={`Checked at Tick #${state.integrity.tick} (${state.integrity.checkedAtIso})`}
        >
          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between rounded-lg border border-emerald-500/35 bg-emerald-500/10 p-3">
              <div className="flex items-center gap-2 font-semibold text-emerald-200">
                <ShieldCheck className="h-5 w-5 text-emerald-400" />
                Inventory & Equipment Invariant Check: {state.integrity.passed ? 'PASSED' : 'FAILED'}
              </div>
              <span className="font-mono text-emerald-300">
                {state.integrity.totalBatteriesObserved} / {state.integrity.totalBatteriesExpected} packs
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
              <div className="rounded border border-[#1A2742] bg-[#080F20] p-2.5">
                Duplicate IDs: <strong className="text-emerald-300">{state.integrity.duplicateBatteryIds.length}</strong>
              </div>
              <div className="rounded border border-[#1A2742] bg-[#080F20] p-2.5">
                Double-counted Stations: <strong className="text-emerald-300">{state.integrity.doubleCountedStations.length}</strong>
              </div>
              <div className="rounded border border-[#1A2742] bg-[#080F20] p-2.5">
                Reconciliation Errors: <strong className="text-emerald-300">{state.integrity.reconciliationErrors.length}</strong>
              </div>
              <div className="rounded border border-[#1A2742] bg-[#080F20] p-2.5">
                Charger Limit Violations: <strong className="text-emerald-300">{state.integrity.chargerLimitViolations.length}</strong>
              </div>
            </div>

            <div className="rounded-lg border border-[#1A2742] bg-[#080F20] p-3">
              <div className="font-semibold text-slate-200">Mandatory Safety & Simulation Disclaimers</div>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px] text-slate-400">
                <li>Prototype runs strictly on documented synthetic city parameters (20 stations, 320 packs, Seed #{state.meta.seed}).</li>
                <li>Never overrides BMS hardware interlocks or recommends charging past pack thermal/C-rate limits.</li>
                <li>Does not represent live Battery Smart production systems or claim real-world commercial deployment.</li>
              </ul>
            </div>
          </div>
        </Panel>
      </div>

      <Panel
        title={`Immutable Provenance & Action Audit Ledger (${entries.length})`}
        rightAction={
          <select
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value)}
            className="rounded border border-[#1E2D4A] bg-[#070D1B] px-2.5 py-1 text-xs text-slate-200"
          >
            <option value="all">All Categories</option>
            <option value="recommendation">Recommendations</option>
            <option value="approval">Approvals</option>
            <option value="execution">Executions</option>
            <option value="verification">Verifications</option>
            <option value="scenario">Scenarios</option>
            <option value="safety">Safety Holds</option>
          </select>
        }
      >
        <div className="max-h-80 space-y-1.5 overflow-y-auto pr-1 text-xs">
          {entries.map((e) => (
            <div
              key={e.auditId}
              className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#182540] bg-[#080F20] px-3 py-2"
            >
              <div>
                <span className="mr-2 rounded bg-[#111C33] px-1.5 py-0.5 font-mono text-[10px] uppercase text-sky-300">
                  {e.category}
                </span>
                <strong className="text-slate-100">{e.summary}</strong>
                <div className="mt-0.5 text-[11px] text-slate-400">{e.details}</div>
              </div>
              <div className="text-right font-mono text-[10px] text-slate-500">
                <div>Tick {e.tick} · {e.actorRole}</div>
                <div>{e.provenanceRef ?? e.stationId ?? 'NETWORK'}</div>
              </div>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
}
