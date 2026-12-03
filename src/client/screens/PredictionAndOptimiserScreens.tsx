import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Flame,
  Sliders,
  XCircle,
  Zap,
} from 'lucide-react';
import type {
  ForecastEvaluationMetrics,
  NetworkStatePayload,
  OptimizationWeights,
  UserRole,
} from '../../shared/types.js';
import { api } from '../api.js';
import {
  ForecastRibbonChart,
  Panel,
  SeverityBadge,
} from '../components/UiPrimitives.js';

export function DemandIntelligenceScreen({
  state,
  selectedStationId,
  onSelectStation,
}: {
  state: NetworkStatePayload;
  selectedStationId: string;
  onSelectStation: (id: string) => void;
}) {
  const [regime, setRegime] = useState<'all' | 'calm' | 'peak' | 'surge'>('all');
  const [regimeEval, setRegimeEval] = useState<ForecastEvaluationMetrics | null>(null);

  const station = state.stations.find((s) => s.stationId === selectedStationId) ?? state.stations[0];
  const buckets = state.forecastsByStation[station.stationId] ?? [];

  useEffect(() => {
    let active = true;
    api
      .evaluateForecast(station.stationId, regime)
      .then((res) => {
        if (active) setRegimeEval(res.evaluation);
      })
      .catch(() => {
        if (active) setRegimeEval(null);
      });
    return () => {
      active = false;
    };
  }, [station.stationId, regime, state.meta.tick]);

  const fallbackEval =
    state.forecastEvalByStation.find((e) => e.stationId === station.stationId) ??
    state.forecastEvalByStation[0];
  const evalData = regimeEval ?? fallbackEval;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">
            Demand Intelligence & Causal Forecast Evaluation
          </h2>
          <p className="text-xs text-slate-400">
            Walk-forward held-out evaluation (zero future leakage) with CUSUM surge detection & P10–P90 conformal intervals
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={station.stationId}
            onChange={(e) => onSelectStation(e.target.value)}
            className="rounded-lg border border-[#1E2D4A] bg-[#0B1324] px-3 py-1.5 text-xs text-slate-100"
          >
            {state.stations.map((s) => (
              <option key={s.stationId} value={s.stationId}>
                {s.code} · {s.name.split('·')[1]?.trim()}
              </option>
            ))}
          </select>
          <div className="flex rounded-lg border border-[#1E2D4A] bg-[#0B1324] p-1">
            {(['all', 'calm', 'peak', 'surge'] as const).map((r) => (
              <button
                key={r}
                onClick={() => setRegime(r)}
                className={`rounded px-2.5 py-1 text-xs capitalize ${
                  regime === r ? 'bg-sky-500 font-semibold text-slate-950' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {r}
              </button>
            ))}
          </div>
        </div>
      </div>

      <Panel
        title={`${station.name} · 4-Hour Rolling Forecast (15-Min Buckets)`}
        subtitle={`Zone: ${station.zone.replace('_', ' ')} · Evaluating SWAPWISE Contextual+EWMA vs Seasonal & Rolling MA(4)`}
      >
        <ForecastRibbonChart buckets={buckets} height={240} />
      </Panel>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <Panel
          className="lg:col-span-7"
          title={`Held-Out Walk-Forward Error Matrix (Regime: ${regime.toUpperCase()})`}
          subtitle={`Strict causal evaluation across ${evalData?.holdoutCount ?? 0} held-out intervals`}
        >
          {evalData && (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#1A2742] text-[11px] text-slate-400 uppercase">
                  <th className="py-2">Model</th>
                  <th className="px-2 py-2 text-right">MAE (req/15m)</th>
                  <th className="px-2 py-2 text-right">RMSE</th>
                  <th className="px-2 py-2 text-right">sMAPE</th>
                  <th className="pl-2 py-2 text-right">80% Interval Coverage</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#131F36] font-mono">
                <tr>
                  <td className="py-2.5 font-sans text-slate-300">Baseline · Rolling MA(4)</td>
                  <td className="px-2 py-2.5 text-right">{evalData.models.naiveMa.mae}</td>
                  <td className="px-2 py-2.5 text-right">{evalData.models.naiveMa.rmse}</td>
                  <td className="px-2 py-2.5 text-right">{evalData.models.naiveMa.smape}%</td>
                  <td className="pl-2 py-2.5 text-right text-slate-500">N/A (point)</td>
                </tr>
                <tr>
                  <td className="py-2.5 font-sans text-slate-300">Baseline · Diurnal Seasonal Profile</td>
                  <td className="px-2 py-2.5 text-right">{evalData.models.seasonal.mae}</td>
                  <td className="px-2 py-2.5 text-right">{evalData.models.seasonal.rmse}</td>
                  <td className="px-2 py-2.5 text-right">{evalData.models.seasonal.smape}%</td>
                  <td className="pl-2 py-2.5 text-right text-slate-500">N/A (point)</td>
                </tr>
                <tr className="bg-sky-500/10">
                  <td className="py-2.5 font-sans font-semibold text-sky-200">
                    SWAPWISE Contextual + EWMA + CUSUM
                  </td>
                  <td className="px-2 py-2.5 text-right font-semibold text-emerald-300">
                    {evalData.models.swapwise.mae}
                  </td>
                  <td className="px-2 py-2.5 text-right text-sky-200">
                    {evalData.models.swapwise.rmse}
                  </td>
                  <td className="px-2 py-2.5 text-right text-sky-200">
                    {evalData.models.swapwise.smape}%
                  </td>
                  <td className="pl-2 py-2.5 text-right font-semibold text-emerald-300">
                    {evalData.models.swapwise.interval80CoveragePct}%
                  </td>
                </tr>
              </tbody>
            </table>
          )}
        </Panel>

        <Panel
          className="lg:col-span-5"
          title="Network-Wide Station MAE Leaderboard"
          subtitle="Inspect forecast error heterogeneity across all 20 stations"
        >
          <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1 text-xs">
            {state.forecastEvalByStation.map((ev) => {
              const st = state.stations.find((s) => s.stationId === ev.stationId);
              return (
                <div
                  key={ev.stationId}
                  onClick={() => onSelectStation(ev.stationId)}
                  className={`flex cursor-pointer items-center justify-between rounded border px-2.5 py-1.5 font-mono ${
                    ev.stationId === station.stationId
                      ? 'border-sky-400 bg-sky-500/15'
                      : 'border-[#182540] bg-[#080F20] hover:border-[#294068]'
                  }`}
                >
                  <span className="text-slate-200">
                    {st?.code} <span className="font-sans text-[11px] text-slate-400">({st?.zone})</span>
                  </span>
                  <span className="text-[11px]">
                    SW <strong className="text-emerald-300">{ev.models.swapwise.mae}</strong> vs MA{' '}
                    <span className="text-slate-400">{ev.models.naiveMa.mae}</span>
                  </span>
                </div>
              );
            })}
          </div>
        </Panel>
      </div>
    </div>
  );
}

export function ChargingOptimiserScreen({
  state,
  selectedStationId,
  onSelectStation,
  onApplySchedule,
  activeRole,
  busy,
}: {
  state: NetworkStatePayload;
  selectedStationId: string;
  onSelectStation: (id: string) => void;
  onApplySchedule: (stationId: string) => void;
  activeRole: UserRole;
  busy: boolean;
}) {
  const station = state.stations.find((s) => s.stationId === selectedStationId) ?? state.stations[0];
  const plan = state.chargingPlans[station.stationId];
  const canApply =
    activeRole === 'network_ops_manager' ||
    activeRole === 'station_operator' ||
    activeRole === 'executive_admin';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">
            Charging Schedule Optimiser (Equipment & Pack-Limit Constrained)
          </h2>
          <p className="text-xs text-slate-400">
            Prioritises charging by future compatibility deficit, time-to-ready efficiency, feeder cap, and thermal derating
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={station.stationId}
            onChange={(e) => onSelectStation(e.target.value)}
            className="rounded-lg border border-[#1E2D4A] bg-[#0B1324] px-3 py-1.5 text-xs text-slate-100"
          >
            {state.stations.map((s) => (
              <option key={s.stationId} value={s.stationId}>
                {s.code} · {s.name.split('·')[1]?.trim()}
              </option>
            ))}
          </select>
          <button
            disabled={busy || !canApply}
            onClick={() => onApplySchedule(station.stationId)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-40"
          >
            <Zap className="h-3.5 w-3.5" /> Apply Priority Schedule
          </button>
        </div>
      </div>

      {plan && (
        <>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
            <div className="rounded-xl border border-[#1E2D4A] bg-[#0B1324] p-3.5">
              <div className="text-[11px] text-slate-400 uppercase">Station Feeder Load</div>
              <div className="mt-1 font-mono text-xl font-semibold text-sky-300">
                {plan.allocatedTotalKw} / {plan.feederCapKw} kW
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-sky-400"
                  style={{ width: `${Math.min(100, (plan.allocatedTotalKw / plan.feederCapKw) * 100)}%` }}
                />
              </div>
            </div>
            <div className="rounded-xl border border-[#1E2D4A] bg-[#0B1324] p-3.5">
              <div className="text-[11px] text-slate-400 uppercase">Operational Chargers</div>
              <div className="mt-1 font-mono text-xl font-semibold text-slate-100">
                {plan.activeSlotsCount} / {plan.totalSlotsCount} Slots
              </div>
              <div className="mt-1 text-xs text-slate-400">
                Urgent class: {plan.urgentClassNeeded ?? 'Balanced'}
              </div>
            </div>
            <div className="rounded-xl border border-[#1E2D4A] bg-[#0B1324] p-3.5">
              <div className="text-[11px] text-slate-400 uppercase">Baseline FIFO Mean Ready</div>
              <div className="mt-1 font-mono text-xl font-semibold text-amber-300">
                {plan.baselineAvgMinutesToReady} min
              </div>
              <div className="mt-1 text-xs text-slate-400">Equal power split without demand weights</div>
            </div>
            <div className="rounded-xl border border-[#1E2D4A] bg-[#0B1324] p-3.5">
              <div className="text-[11px] text-slate-400 uppercase">SWAPWISE Priority Ready</div>
              <div className="mt-1 font-mono text-xl font-semibold text-emerald-300">
                {plan.swapwiseAvgMinutesToReady} min
              </div>
              <div className="mt-1 text-xs text-emerald-300/80">
                {Math.max(0, plan.baselineAvgMinutesToReady - plan.swapwiseAvgMinutesToReady)} min faster recovery
              </div>
            </div>
          </div>

          <Panel
            title={`${station.code} · Proposed Slot-by-Slot Charging Allocation`}
            subtitle="Respects individual pack maxChargeKw, thermal derating interlocks, and station feeder limits"
          >
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#1A2742] text-[11px] text-slate-400 uppercase">
                    <th className="py-2 pr-2">Slot</th>
                    <th className="px-2 py-2">Assigned Pack</th>
                    <th className="px-2 py-2">Class</th>
                    <th className="px-2 py-2 text-right">SoC / SoH</th>
                    <th className="px-2 py-2 text-right">Temp</th>
                    <th className="px-2 py-2 text-right">Power (Pack Max)</th>
                    <th className="px-2 py-2 text-right">ETA 90%</th>
                    <th className="pl-3 py-2">Constraint & Priority Rationale</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#131F36] font-mono">
                  {plan.slots.map((sl) => (
                    <tr key={sl.slotId} className="hover:bg-[#101A30]">
                      <td className="py-2.5 pr-2 font-semibold text-slate-200">{sl.slotId}</td>
                      <td className="px-2 py-2.5 text-sky-300">{sl.batteryId ?? '—'}</td>
                      <td className="px-2 py-2.5 text-slate-300">{sl.compatibilityClass ?? '—'}</td>
                      <td className="px-2 py-2.5 text-right">
                        {sl.batteryId ? `${sl.currentSoc}% / ${sl.sohEstimate}%` : '—'}
                      </td>
                      <td className="px-2 py-2.5 text-right">
                        {sl.batteryId ? (
                          <span className={sl.thermalDerated ? 'inline-flex items-center gap-1 text-amber-300' : 'text-slate-300'}>
                            {sl.thermalDerated && <Flame className="h-3 w-3" />}
                            {sl.temperatureC}°C
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-2 py-2.5 text-right text-emerald-300">
                        {sl.batteryId ? `${sl.allocatedKw}kW (${sl.packMaxKw}kW)` : '0 kW'}
                      </td>
                      <td className="px-2 py-2.5 text-right">{sl.batteryId ? `${sl.estimatedMinutesTo90}m` : '—'}</td>
                      <td className="pl-3 py-2.5 font-sans text-[11px] text-slate-300">{sl.rationale}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-4 flex flex-wrap gap-2 border-t border-[#1A2742] pt-3">
              {plan.constraintsVerified.map((c, idx) => (
                <span
                  key={idx}
                  className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] text-emerald-200"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> {c}
                </span>
              ))}
            </div>
          </Panel>
        </>
      )}
    </div>
  );
}

export function NetworkOptimiserScreen({
  state,
  onUpdateWeights,
  onDecideRec,
  activeRole,
  busy,
}: {
  state: NetworkStatePayload;
  onUpdateWeights: (w: OptimizationWeights) => void;
  onDecideRec: (id: string, decision: 'approve' | 'reject') => void;
  activeRole: UserRole;
  busy: boolean;
}) {
  const [weights, setWeights] = useState<OptimizationWeights>(state.meta.weights);
  const [selectedRecId, setSelectedRecId] = useState<string>(
    state.recommendations[0]?.recommendationId ?? '',
  );

  useEffect(() => {
    setWeights(state.meta.weights);
  }, [state.meta.weights]);

  const activeRec =
    state.recommendations.find((r) => r.recommendationId === selectedRecId) ??
    state.recommendations[0];
  const canTune = activeRole === 'network_ops_manager' || activeRole === 'executive_admin';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">
            Constraint-Based Network Allocation Optimiser
          </h2>
          <p className="text-xs text-slate-400">
            Transparent multi-objective solver: Minimise α·Shortage + β·Transfer + γ·Charging + δ·Degradation under hard constraints
          </p>
        </div>
      </div>

      {/* Interactive Objective Weights */}
      <Panel
        title="Interpretable Objective Function Weights (α, β, γ, δ)"
        subtitle="Adjust business trade-offs and re-solve pending cross-station recommendations in real time"
        rightAction={
          <button
            disabled={busy || !canTune}
            onClick={() => onUpdateWeights(weights)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-40"
          >
            <Sliders className="h-3.5 w-3.5" /> Re-Solve with Weights
          </button>
        }
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { key: 'alphaShortage' as const, label: 'α · Shortage Penalty', desc: 'Cost per unmet swap request' },
            { key: 'betaTransfer' as const, label: 'β · Transfer Cost Weight', desc: 'Logistics distance & van cost' },
            { key: 'gammaCharging' as const, label: 'γ · Charging Priority Weight', desc: 'Feeder reallocation cost' },
            { key: 'deltaDegradation' as const, label: 'δ · Degradation Weight', desc: 'Thermal & SoH wear penalty' },
          ].map((item) => (
            <div key={item.key} className="rounded-lg border border-[#1A2742] bg-[#080F20] p-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-200">{item.label}</span>
                <span className="font-mono font-bold text-sky-300">{weights[item.key]}</span>
              </div>
              <input
                type="range"
                min={1}
                max={35}
                value={weights[item.key]}
                onChange={(e) => setWeights({ ...weights, [item.key]: Number(e.target.value) })}
                className="mt-2 w-full accent-sky-400"
              />
              <div className="mt-1 text-[11px] text-slate-500">{item.desc}</div>
            </div>
          ))}
        </div>
      </Panel>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <Panel
          className="xl:col-span-5"
          title={`Active & Historical Recommendations (${state.recommendations.length})`}
          subtitle="Select a shortage event to inspect accepted plan vs rejected alternatives"
        >
          {state.recommendations.length === 0 ? (
            <p className="text-xs text-slate-400">No shortage recommendations generated yet.</p>
          ) : (
            <div className="max-h-[460px] space-y-2 overflow-y-auto pr-1">
              {state.recommendations.map((rec) => (
                <div
                  key={rec.recommendationId}
                  onClick={() => setSelectedRecId(rec.recommendationId)}
                  className={`cursor-pointer rounded-lg border p-3 transition ${
                    activeRec?.recommendationId === rec.recommendationId
                      ? 'border-sky-400 bg-sky-500/15'
                      : 'border-[#1A2742] bg-[#080F20] hover:border-[#2C426B]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <SeverityBadge severity={rec.severity} />
                    <span className="font-mono text-[10px] uppercase text-sky-300">{rec.status}</span>
                  </div>
                  <div className="mt-1.5 text-xs font-semibold text-slate-100">
                    {rec.recommendedAction.title}
                  </div>
                  <div className="mt-1 flex justify-between font-mono text-[11px] text-slate-400">
                    <span>{rec.compatibilityClass}</span>
                    <span>Total Z = {rec.recommendedAction.objectiveCostBreakdown.totalObjectiveCost}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel
          className="xl:col-span-7"
          title={activeRec ? `Explainability & Constraint Audit · ${activeRec.recommendationId}` : 'Select Recommendation'}
          subtitle={activeRec?.riskSummary}
        >
          {activeRec ? (
            <div className="space-y-4">
              {/* Accepted Plan Card */}
              <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/5 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-semibold tracking-wider text-emerald-300 uppercase">
                      Optimal Feasible Plan Selected
                    </div>
                    <div className="mt-0.5 text-sm font-semibold text-slate-100">
                      {activeRec.recommendedAction.title}
                    </div>
                  </div>
                  {activeRec.status === 'pending_approval' && canTune && (
                    <div className="flex gap-2">
                      <button
                        disabled={busy}
                        onClick={() => onDecideRec(activeRec.recommendationId, 'approve')}
                        className="rounded-md bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
                      >
                        Approve & Execute
                      </button>
                      <button
                        disabled={busy}
                        onClick={() => onDecideRec(activeRec.recommendationId, 'reject')}
                        className="rounded-md border border-rose-500/40 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/10"
                      >
                        Reject
                      </button>
                    </div>
                  )}
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 font-mono text-xs sm:grid-cols-5">
                  <div className="rounded bg-[#080F20] p-2">
                    <div className="text-[10px] text-slate-400">α·Shortage</div>
                    <div className="text-slate-100">{activeRec.recommendedAction.objectiveCostBreakdown.shortageCost}</div>
                  </div>
                  <div className="rounded bg-[#080F20] p-2">
                    <div className="text-[10px] text-slate-400">β·Transfer</div>
                    <div className="text-slate-100">{activeRec.recommendedAction.objectiveCostBreakdown.transferCost}</div>
                  </div>
                  <div className="rounded bg-[#080F20] p-2">
                    <div className="text-[10px] text-slate-400">γ·Charging</div>
                    <div className="text-slate-100">{activeRec.recommendedAction.objectiveCostBreakdown.chargingCost}</div>
                  </div>
                  <div className="rounded bg-[#080F20] p-2">
                    <div className="text-[10px] text-slate-400">δ·Degrad.</div>
                    <div className="text-slate-100">{activeRec.recommendedAction.objectiveCostBreakdown.degradationCost}</div>
                  </div>
                  <div className="rounded border border-sky-500/40 bg-sky-500/10 p-2">
                    <div className="text-[10px] text-sky-300">Total Cost Z</div>
                    <div className="font-bold text-sky-200">{activeRec.recommendedAction.objectiveCostBreakdown.totalObjectiveCost}</div>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5">
                  {activeRec.recommendedAction.constraintChecks.map((ck, i) => (
                    <span
                      key={i}
                      className="inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-[#080F20] px-2 py-1 text-[11px] text-emerald-200"
                    >
                      <CheckCircle2 className="h-3 w-3 text-emerald-400" />
                      {ck.detail}
                    </span>
                  ))}
                </div>
              </div>

              {/* Rejected & Sub-Optimal Alternatives Table */}
              <div>
                <div className="mb-2 text-xs font-semibold text-slate-300">
                  Evaluated Alternatives & Why They Were Rejected / Outperformed ({activeRec.rejectedAlternatives.length})
                </div>
                <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                  {activeRec.rejectedAlternatives.map((alt) => (
                    <div
                      key={alt.candidateId}
                      className={`rounded-lg border p-2.5 text-xs ${
                        alt.feasible
                          ? 'border-[#1E2D4A] bg-[#080F20]'
                          : 'border-rose-500/30 bg-rose-500/5'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium text-slate-200">{alt.title}</span>
                        <span className="font-mono text-[11px] text-slate-400">
                          Z = {alt.objectiveCostBreakdown.totalObjectiveCost}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center gap-1.5 text-[11px]">
                        {alt.feasible ? (
                          <span className="text-amber-300">
                            Feasible but higher total objective cost than optimal recommendation (ETA {alt.etaMinutes}m).
                          </span>
                        ) : (
                          <span className="flex items-center gap-1 text-rose-300">
                            <XCircle className="h-3.5 w-3.5 shrink-0" />
                            {alt.rejectionReason}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-400">Trigger a scenario or advance ticks to inspect solver trade-offs.</p>
          )}
        </Panel>
      </div>
    </div>
  );
}
