import { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  MapPin,
  Play,
  ShieldCheck,
  Truck,
  Zap,
} from 'lucide-react';
import type { CompatibilityClass, NetworkStatePayload } from '../../shared/types.js';
import { NetworkMapSvg } from '../components/NetworkMapSvg.js';
import {
  ClosedLoopPipelineBar,
  ForecastRibbonChart,
  KpiCard,
  Panel,
  STATE_META,
  SeverityBadge,
} from '../components/UiPrimitives.js';

export type ScreenId =
  | 'overview'
  | 'map'
  | 'stations'
  | 'batteries'
  | 'demand'
  | 'charging'
  | 'optimiser'
  | 'assurance'
  | 'incidents'
  | 'simulation'
  | 'analytics'
  | 'audit';

export function OverviewScreen({
  state,
  onNavigate,
  onSelectStation,
  onTriggerDemoStory,
  onQuickApprove,
  busy,
}: {
  state: NetworkStatePayload;
  onNavigate: (screen: ScreenId) => void;
  onSelectStation: (stationId: string) => void;
  onTriggerDemoStory: () => void;
  onQuickApprove: (recId: string) => void;
  busy: boolean;
}) {
  const { overview, incidents, recommendations, activeTransfers, auditLog, integrity } = state;
  const openRecs = recommendations.filter((r) => r.status === 'pending_approval');
  const activeIncidents = incidents.filter((i) => i.status === 'open' || i.status === 'mitigating');
  const latestRec = recommendations[0];

  return (
    <div className="space-y-5">
      {/* Primary Story Flow Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-sky-500/30 bg-gradient-to-r from-[#0C1D3A] via-[#0B1730] to-[#0B1324] px-5 py-4">
        <div className="max-w-3xl space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md bg-sky-500/20 px-2 py-0.5 font-mono text-[11px] font-semibold text-sky-300">
              CLOSED-LOOP DECISION ENGINE
            </span>
            <span className="text-xs text-slate-400">
              Primary Flow: Overview → Live Map → Incident → Recommendation → Simulation → Outcome
            </span>
          </div>
          <h2 className="text-base font-semibold text-slate-100">
            {state.meta.activeScenarioLabel
              ? `Active Scenario: ${state.meta.activeScenarioLabel}`
              : 'Network operating on nominal synthetic forecast — trigger a live disruption to test closed-loop recovery'}
          </h2>
          <div className="pt-1">
            <ClosedLoopPipelineBar activeStage={latestRec?.stage ?? 'detect'} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            disabled={busy}
            onClick={onTriggerDemoStory}
            className="inline-flex items-center gap-2 rounded-lg bg-sky-500 px-3.5 py-2 text-xs font-semibold text-slate-950 shadow-sm transition hover:bg-sky-400 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            Trigger 45m Station B Shortage
          </button>
          <button
            onClick={() => onNavigate('map')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#294068] bg-[#101C34] px-3 py-2 text-xs font-medium text-slate-200 hover:border-sky-400/50"
          >
            Open Live Map <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* 6 KPI Cards */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <KpiCard
          label="Successful Swap Rate"
          value={`${overview.overallSwapRatePct.toFixed(1)}%`}
          sublabel={`Stockout rate ${overview.stockoutRatePct.toFixed(2)}%`}
          tone={overview.stockoutRatePct > 5 ? 'critical' : overview.stockoutRatePct > 2 ? 'warn' : 'good'}
          badge="Service"
        />
        <KpiCard
          label="Serviceable Inventory"
          value={`${overview.stateTotals.available} / ${overview.totalBatteries}`}
          sublabel={`${overview.stateTotals.charging} charging · ${overview.stateTotals.in_transit} in transit`}
          tone="info"
          badge="320 Packs"
        />
        <KpiCard
          label="Priority Incidents"
          value={overview.activeIncidentsCount}
          sublabel={`${overview.pendingApprovalsCount} awaiting human approval`}
          tone={overview.activeIncidentsCount > 0 ? 'warn' : 'good'}
          badge="Ops Queue"
        />
        <KpiCard
          label="Avg Wait Time"
          value={`${overview.avgWaitMinutes.toFixed(1)} min`}
          sublabel={`Charger util ${overview.chargerUtilizationPct.toFixed(0)}%`}
          tone={overview.avgWaitMinutes > 5 ? 'warn' : 'neutral'}
          badge="Queueing"
        />
        <KpiCard
          label="Constraint Feasibility"
          value={`${overview.recommendationFeasibilityPct.toFixed(0)}%`}
          sublabel={`Exec rate ${overview.executionSuccessRatePct.toFixed(0)}% · MAE ${overview.forecastMeanMae}`}
          tone="good"
          badge="Guardrails"
        />
        <KpiCard
          label="Data Integrity Guard"
          value={integrity.passed ? 'PASS' : 'FAIL'}
          sublabel={`${integrity.totalBatteriesObserved}/${integrity.totalBatteriesExpected} reconciled`}
          tone={integrity.passed ? 'good' : 'critical'}
          badge={`Tick #${state.meta.tick}`}
        />
      </div>

      {/* Main Split: Priority Risk Radar + Pending Interventions & State Bar */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <Panel
          className="xl:col-span-7"
          title="Priority Shortage Risks & Forecast Alerts"
          subtitle="Ranked by projected deficit severity, forecast confidence, and operational horizon"
          rightAction={
            <button
              onClick={() => onNavigate('incidents')}
              className="text-xs font-medium text-sky-400 hover:text-sky-300"
            >
              View Incident Centre →
            </button>
          }
        >
          {activeIncidents.length === 0 ? (
            <div className="flex items-center gap-3 rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-4 text-xs text-emerald-200">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              No active shortage alerts in the next 60-minute horizon. Advance ticks or trigger a disruption in Simulation Lab.
            </div>
          ) : (
            <div className="space-y-3">
              {activeIncidents.slice(0, 5).map((inc) => {
                const rec = recommendations.find((r) => r.recommendationId === inc.recommendationId);
                return (
                  <div
                    key={inc.incidentId}
                    className="rounded-lg border border-[#1E2D4A] bg-[#080F20] p-3.5 transition hover:border-[#2C426B]"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <SeverityBadge severity={inc.severity} />
                          <span className="font-mono text-xs font-semibold text-slate-100">
                            {inc.title}
                          </span>
                          <span className="rounded bg-[#111C33] px-1.5 py-0.5 font-mono text-[10px] text-sky-300">
                            {inc.compatibilityClass}
                          </span>
                        </div>
                        <p className="text-xs text-slate-400">{inc.factors[0]}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => {
                            onSelectStation(inc.stationId);
                            onNavigate('map');
                          }}
                          className="rounded border border-[#24375A] px-2 py-1 text-[11px] text-slate-300 hover:border-sky-400"
                        >
                          Inspect Map
                        </button>
                        {rec && rec.status === 'pending_approval' && (
                          <button
                            disabled={busy}
                            onClick={() => onQuickApprove(rec.recommendationId)}
                            className="rounded bg-emerald-500/90 px-2.5 py-1 text-[11px] font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                          >
                            Approve Plan
                          </button>
                        )}
                      </div>
                    </div>
                    {rec && (
                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[#16233C] pt-2 text-[11px]">
                        <span className="text-sky-300">
                          Recommended: <strong className="font-medium text-slate-100">{rec.recommendedAction.title}</strong>
                        </span>
                        <span className="font-mono text-slate-400">
                          Conf {Math.round(rec.provenance.confidenceScore * 100)}% · Status: {rec.status}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Panel>

        <div className="space-y-5 xl:col-span-5">
          <Panel
            title="Fleet Inventory Conservation (320 Packs)"
            subtitle="Mutually exclusive states reconciled across 20 stations & active transfers"
          >
            <div className="flex h-3.5 w-full overflow-hidden rounded-full bg-[#070D1B]">
              {(Object.keys(STATE_META) as Array<keyof typeof STATE_META>).map((st) => {
                const count = overview.stateTotals[st];
                if (!count) return null;
                const pct = (count / overview.totalBatteries) * 100;
                return (
                  <div
                    key={st}
                    style={{ width: `${pct}%`, backgroundColor: STATE_META[st].barColor }}
                    title={`${STATE_META[st].label}: ${count}`}
                  />
                );
              })}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
              {(Object.keys(STATE_META) as Array<keyof typeof STATE_META>).map((st) => (
                <div
                  key={st}
                  className="flex items-center justify-between rounded-md border border-[#17243E] bg-[#080F20] px-2.5 py-1.5"
                >
                  <span className="flex items-center gap-1.5 text-slate-300">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: STATE_META[st].barColor }}
                    />
                    {STATE_META[st].label}
                  </span>
                  <span className="font-mono font-semibold text-slate-100">
                    {overview.stateTotals[st]}
                  </span>
                </div>
              ))}
            </div>
          </Panel>

          <Panel
            title="Active Transfers & Recent Decisions"
            subtitle={`${openRecs.length} pending approval · ${activeTransfers.filter((t) => t.status === 'in_transit').length} in transit`}
            rightAction={
              <button
                onClick={() => onNavigate('optimiser')}
                className="text-xs font-medium text-sky-400 hover:text-sky-300"
              >
                Optimiser →
              </button>
            }
          >
            <div className="space-y-2.5 text-xs">
              {activeTransfers
                .filter((t) => t.status === 'in_transit')
                .slice(0, 3)
                .map((tr) => (
                  <div
                    key={tr.transferId}
                    className="flex items-center justify-between rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-2"
                  >
                    <div className="flex items-center gap-2">
                      <Truck className="h-4 w-4 text-sky-300" />
                      <div>
                        <div className="font-mono font-semibold text-sky-100">
                          {tr.fromStationId} → {tr.toStationId} ({tr.batteryIds.length}× {tr.compatibilityClass})
                        </div>
                        <div className="text-[11px] text-sky-300/80">
                          ETA Tick #{tr.etaTick} · {tr.distanceKm} km
                        </div>
                      </div>
                    </div>
                    <span className="rounded bg-sky-400/20 px-2 py-0.5 font-mono text-[10px] text-sky-200">
                      IN TRANSIT
                    </span>
                  </div>
                ))}

              {auditLog.slice(0, 4).map((entry) => (
                <div
                  key={entry.auditId}
                  className="flex items-start gap-2.5 rounded-lg border border-[#182540] bg-[#080F20] px-3 py-2"
                >
                  <Activity className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-slate-200">{entry.summary}</div>
                    <div className="truncate text-[11px] text-slate-400">{entry.details}</div>
                  </div>
                  <span className="font-mono text-[10px] text-slate-500">T{entry.tick}</span>
                </div>
              ))}
            </div>
          </Panel>
        </div>
      </div>

      {/* Counterfactual Banner if scenario has been triggered */}
      {state.counterfactual && (
        <Panel
          title={`Measured Counterfactual Snapshot · ${state.counterfactual.scenarioLabel}`}
          subtitle={`Identical random seed comparison over ${state.counterfactual.horizonTicks * 15} simulated minutes`}
          rightAction={
            <button
              onClick={() => onNavigate('analytics')}
              className="text-xs font-medium text-sky-400 hover:text-sky-300"
            >
              Open Full Multi-Seed Benchmarks →
            </button>
          }
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/5 p-3.5">
              <div className="text-xs font-semibold text-rose-300">Do Nothing (Baseline A)</div>
              <div className="mt-1 font-mono text-2xl font-bold text-rose-100">
                {state.counterfactual.doNothing.stockoutRatePct}% stockouts
              </div>
              <div className="mt-1 text-xs text-slate-400">
                {state.counterfactual.doNothing.totalStockouts} missed swaps · {state.counterfactual.doNothing.avgWaitMinutes}m avg wait
              </div>
            </div>
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3.5">
              <div className="text-xs font-semibold text-emerald-300">With SWAPWISE Orchestration</div>
              <div className="mt-1 font-mono text-2xl font-bold text-emerald-100">
                {state.counterfactual.withSwapwise.stockoutRatePct}% stockouts
              </div>
              <div className="mt-1 text-xs text-slate-400">
                {state.counterfactual.withSwapwise.transfersExecuted} transfer(s) ({state.counterfactual.withSwapwise.transferDistanceKm} km) · {state.counterfactual.withSwapwise.avgWaitMinutes}m wait
              </div>
            </div>
            <div className="rounded-lg border border-sky-500/30 bg-sky-500/5 p-3.5">
              <div className="text-xs font-semibold text-sky-300">Net Simulated Impact</div>
              <div className="mt-1 font-mono text-2xl font-bold text-sky-100">
                +{state.counterfactual.withSwapwise.stockoutsPrevented} swaps saved
              </div>
              <div className="mt-1 text-xs text-slate-400">
                Measured in twin simulation under hard reserve & compatibility constraints
              </div>
            </div>
          </div>
        </Panel>
      )}
    </div>
  );
}

export function LiveMapScreen({
  state,
  selectedStationId,
  onSelectStation,
  onNavigate,
}: {
  state: NetworkStatePayload;
  selectedStationId: string;
  onSelectStation: (stationId: string) => void;
  onNavigate: (screen: ScreenId) => void;
}) {
  const [filterClass, setFilterClass] = useState<CompatibilityClass | 'ALL'>('ALL');
  const selected =
    state.stations.find((s) => s.stationId === selectedStationId) ?? state.stations[0];
  const forecast = state.forecastsByStation[selected.stationId] ?? [];
  const relatedLinks = state.links.filter((l) => l.fromStationId === selected.stationId);
  const stationIncidents = state.incidents.filter(
    (i) => i.stationId === selected.stationId && (i.status === 'open' || i.status === 'mitigating'),
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">Live Network Topology & Corridor Map</h2>
          <p className="text-xs text-slate-400">
            Click any of the 20 stations to inspect real-time inventory, neighbour links, active transfers, and 4h forecast
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[#1E2D4A] bg-[#0B1324] p-1">
          {(['ALL', 'PACK-L2-48V', 'PACK-L3-72V', 'PACK-STD-60V'] as const).map((cls) => (
            <button
              key={cls}
              onClick={() => setFilterClass(cls)}
              className={`rounded-md px-2.5 py-1 font-mono text-xs transition ${
                filterClass === cls
                  ? 'bg-sky-500 text-slate-950 font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {cls === 'ALL' ? 'All Classes' : cls}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <div className="xl:col-span-8">
          <NetworkMapSvg
            stations={state.stations}
            links={state.links}
            activeTransfers={state.activeTransfers}
            incidents={state.incidents}
            recommendations={state.recommendations}
            selectedStationId={selected.stationId}
            onSelectStation={onSelectStation}
            filterClass={filterClass}
          />
        </div>

        <Panel
          className="xl:col-span-4"
          title={`${selected.code} · ${selected.name.split('·')[1]?.trim() ?? selected.name}`}
          subtitle={`Zone: ${selected.zone.replace('_', ' ')} · Status: ${selected.operatingStatus.toUpperCase()}`}
          rightAction={
            <button
              onClick={() => onNavigate('stations')}
              className="rounded border border-[#24375A] px-2 py-1 text-[11px] text-sky-300 hover:border-sky-400"
            >
              Station Detail →
            </button>
          }
        >
          <div className="space-y-4">
            {selected.activeFaults.length > 0 && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-200">
                <div className="flex items-center gap-1.5 font-semibold">
                  <AlertTriangle className="h-3.5 w-3.5" /> Active Station Notices
                </div>
                <ul className="mt-1 list-disc pl-4 text-[11px]">
                  {selected.activeFaults.map((f, idx) => (
                    <li key={idx}>{f}</li>
                  ))}
                </ul>
              </div>
            )}

            <div>
              <div className="mb-1.5 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                Inventory by Compatibility & Serviceability
              </div>
              <div className="space-y-1.5 font-mono text-xs">
                {(['PACK-L2-48V', 'PACK-L3-72V', 'PACK-STD-60V'] as CompatibilityClass[]).map((c) => {
                  const row = selected.inventoryByClassAndState[c];
                  const minRes = selected.minReserveByClass[c];
                  const low = row.available < minRes;
                  return (
                    <div
                      key={c}
                      className={`flex items-center justify-between rounded-lg border px-2.5 py-2 ${
                        low ? 'border-rose-500/40 bg-rose-500/10' : 'border-[#1A2742] bg-[#080F20]'
                      }`}
                    >
                      <span className="text-slate-200">{c}</span>
                      <span className="text-[11px]">
                        <strong className={low ? 'text-rose-300' : 'text-emerald-300'}>{row.available}</strong> avail ·{' '}
                        <span className="text-sky-300">{row.charging}</span> chg ·{' '}
                        <span className="text-slate-400">{row.depleted}</span> dep · res {minRes}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="mb-1.5 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                Permitted Transfer Corridors
              </div>
              <div className="max-h-32 space-y-1.5 overflow-y-auto pr-1 text-xs">
                {relatedLinks.map((lnk) => {
                  const peer = state.stations.find((s) => s.stationId === lnk.toStationId);
                  return (
                    <div
                      key={lnk.linkId}
                      className="flex items-center justify-between rounded border border-[#182540] bg-[#080F20] px-2.5 py-1.5"
                    >
                      <span className="flex items-center gap-1.5 text-slate-200">
                        <MapPin className="h-3 w-3 text-sky-400" />
                        {peer?.code ?? lnk.toStationId} ({lnk.distanceKm}km)
                      </span>
                      <span className={`font-mono text-[11px] ${lnk.disrupted ? 'text-rose-400' : 'text-slate-400'}`}>
                        {lnk.disrupted ? 'DISRUPTED' : `${lnk.travelMinutes}m · cap ${lnk.maxPacksPerDispatch}`}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {stationIncidents.length > 0 && (
              <div className="rounded-lg border border-sky-500/30 bg-sky-500/10 p-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sky-200">Active Incident Mitigation</span>
                  <button
                    onClick={() => onNavigate('incidents')}
                    className="font-medium text-sky-300 underline"
                  >
                    Review Plan →
                  </button>
                </div>
                <p className="mt-1 text-[11px] text-slate-300">{stationIncidents[0].title}</p>
              </div>
            )}

            <div className="flex gap-2 pt-1">
              <button
                onClick={() => onNavigate('charging')}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#24375A] bg-[#101C34] py-2 text-xs font-medium text-slate-200 hover:border-sky-400"
              >
                <Zap className="h-3.5 w-3.5 text-sky-400" /> Charging
              </button>
              <button
                onClick={() => onNavigate('assurance')}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-sky-500/90 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400"
              >
                <ShieldCheck className="h-3.5 w-3.5" /> Swap Assurance
              </button>
            </div>
          </div>
        </Panel>
      </div>

      <Panel
        title={`${selected.code} · 4-Hour Demand Forecast Preview`}
        subtitle="SWAPWISE P10–P90 interval vs Seasonal & Naive baselines"
      >
        <ForecastRibbonChart buckets={forecast} height={175} />
      </Panel>
    </div>
  );
}
