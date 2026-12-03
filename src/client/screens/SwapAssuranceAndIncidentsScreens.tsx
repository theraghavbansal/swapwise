import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Navigation,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type {
  CompatibilityClass,
  NetworkStatePayload,
  SwapAssuranceResponse,
  UserRole,
} from '../../shared/types.js';
import { api } from '../api.js';
import { ClosedLoopPipelineBar, Panel, SeverityBadge } from '../components/UiPrimitives.js';

export function SwapAssuranceScreen({
  state,
  selectedStationId,
  onSelectStation,
  onReserveSwap,
  activeRole,
  busy,
}: {
  state: NetworkStatePayload;
  selectedStationId: string;
  onSelectStation: (id: string) => void;
  onReserveSwap: (stationId: string, compClass: CompatibilityClass, etaMinutes: number) => void;
  activeRole: UserRole;
  busy: boolean;
}) {
  const [compClass, setCompClass] = useState<CompatibilityClass>('PACK-L2-48V');
  const [etaMinutes, setEtaMinutes] = useState<number>(30);
  const [assurance, setAssurance] = useState<SwapAssuranceResponse | null>(null);
  const [reservedBanner, setReservedBanner] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api
      .querySwapAssurance({
        targetStationId: selectedStationId,
        compatibilityClass: compClass,
        etaMinutes,
      })
      .then((res) => {
        if (active) setAssurance(res.assurance);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [selectedStationId, compClass, etaMinutes, state.meta.tick, state.reservations.length, state.batteries]);

  const canReserve =
    activeRole === 'ev_driver' ||
    activeRole === 'network_ops_manager' ||
    activeRole === 'executive_admin';

  const activeDriverReservations = state.reservations.filter((r) => r.status === 'active');

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">
            Driver Swap Assurance Engine (Arrival-Time Probabilistic Projection)
          </h2>
          <p className="text-xs text-slate-400">
            Projects station state at driver arrival time rather than naive current stock counts, with uncertainty disclosure & alternatives
          </p>
        </div>
        <span className="rounded-md border border-sky-500/35 bg-sky-500/10 px-2.5 py-1 font-mono text-[11px] text-sky-300">
          {assurance?.experimentalLabel ?? 'Simulated Arrival-Time Estimate'}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* Driver Input Controls */}
        <Panel
          className="xl:col-span-4"
          title="Driver Swap Query"
          subtitle="Configure destination station, pack compatibility, and travel ETA"
        >
          <div className="space-y-4">
            <div>
              <label className="block text-[11px] font-medium text-slate-400 uppercase">
                Destination Station
              </label>
              <select
                value={selectedStationId}
                onChange={(e) => onSelectStation(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-[#1E2D4A] bg-[#070D1B] px-3 py-2 text-xs text-slate-100"
              >
                {state.stations.map((s) => (
                  <option key={s.stationId} value={s.stationId}>
                    {s.code} · {s.name.split('·')[1]?.trim()} ({s.operatingStatus})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-400 uppercase">
                Vehicle Battery Compatibility Class
              </label>
              <div className="mt-1.5 grid grid-cols-1 gap-1.5">
                {(['PACK-L2-48V', 'PACK-L3-72V', 'PACK-STD-60V'] as CompatibilityClass[]).map((c) => (
                  <button
                    key={c}
                    onClick={() => setCompClass(c)}
                    className={`rounded-lg border px-3 py-2 text-left font-mono text-xs transition ${
                      compClass === c
                        ? 'border-sky-400 bg-sky-500/20 text-sky-200 font-semibold'
                        : 'border-[#1E2D4A] bg-[#080F20] text-slate-300 hover:border-[#2C426B]'
                    }`}
                  >
                    {c}{' '}
                    <span className="font-sans text-[11px] text-slate-400">
                      {c === 'PACK-L2-48V'
                        ? '(2W Delivery)'
                        : c === 'PACK-L3-72V'
                          ? '(3W Cargo)'
                          : '(Commuter 2W/3W)'}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-[11px] font-medium text-slate-400 uppercase">
                  Estimated Arrival Time
                </span>
                <span className="font-mono font-bold text-sky-300">{etaMinutes} min</span>
              </div>
              <input
                type="range"
                min={10}
                max={75}
                step={5}
                value={etaMinutes}
                onChange={(e) => setEtaMinutes(Number(e.target.value))}
                className="mt-2 w-full accent-sky-400"
              />
              <div className="flex justify-between font-mono text-[10px] text-slate-500">
                <span>10m</span>
                <span>30m</span>
                <span>45m</span>
                <span>75m</span>
              </div>
            </div>

            <div className="border-t border-[#1A2742] pt-3">
              <button
                disabled={busy || !canReserve || !assurance || assurance.currentServiceableCount <= 0}
                onClick={() => {
                  onReserveSwap(selectedStationId, compClass, etaMinutes);
                  setReservedBanner(
                    `Simulated reservation placed for ${compClass} at ${assurance?.stationName ?? selectedStationId}`,
                  );
                }}
                className="w-full rounded-lg bg-emerald-500 py-2.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-40"
              >
                Confirm Simulated Swap Reservation (Locks 1 Pack)
              </button>
              <p className="mt-1.5 text-[11px] text-slate-400">
                Distinguishes clearly between probabilistic arrival forecast vs confirmed inventory lock.
              </p>
              {reservedBanner && (
                <div className="mt-2 rounded border border-emerald-500/40 bg-emerald-500/10 p-2 text-[11px] text-emerald-200">
                  {reservedBanner}
                </div>
              )}
            </div>
          </div>
        </Panel>

        {/* Assurance Output & Trajectory */}
        <div className="space-y-5 xl:col-span-8">
          {assurance && (
            <>
              <Panel
                title={`${assurance.stationName} · Arrival-Time Assurance`}
                subtitle={`Brier Calibration Score: ${assurance.calibrationBrierScore} (lower is better) · Reservation State: ${
                  activeDriverReservations.some(
                    (r) => r.stationId === selectedStationId && r.compatibilityClass === compClass,
                  )
                    ? 'CONFIRMED HOLD ACTIVE'
                    : 'FORECAST ESTIMATE ONLY'
                }`}
              >
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <div
                    className={`rounded-xl border p-4 ${
                      assurance.swapProbability >= 0.8
                        ? 'border-emerald-500/40 bg-emerald-500/10'
                        : assurance.swapProbability >= 0.5
                          ? 'border-amber-500/40 bg-amber-500/10'
                          : 'border-rose-500/40 bg-rose-500/10'
                    }`}
                  >
                    <div className="text-[11px] font-semibold text-slate-300 uppercase">
                      Swap Probability at +{etaMinutes}m
                    </div>
                    <div className="mt-1 font-mono text-3xl font-bold text-slate-50">
                      {Math.round(assurance.swapProbability * 100)}%
                    </div>
                    <div className="mt-1 text-xs font-medium text-slate-200">
                      {assurance.availabilityCategory}
                    </div>
                  </div>

                  <div className="rounded-xl border border-[#1E2D4A] bg-[#080F20] p-4">
                    <div className="text-[11px] font-semibold text-slate-400 uppercase">
                      Current vs Projected Stock
                    </div>
                    <div className="mt-1 flex items-baseline gap-2 font-mono">
                      <span className="text-lg text-slate-400">Now: {assurance.currentServiceableCount}</span>
                      <span className="text-slate-600">→</span>
                      <span className="text-2xl font-bold text-sky-300">
                        P50: {assurance.projectedAtArrival.projectedServiceableP50}
                      </span>
                    </div>
                    <div className="mt-1 font-mono text-[11px] text-slate-400">
                      Uncertainty Band [P10–P90]: {assurance.projectedAtArrival.projectedServiceableP10}–
                      {assurance.projectedAtArrival.projectedServiceableP90} packs
                    </div>
                  </div>

                  <div className="rounded-xl border border-[#1E2D4A] bg-[#080F20] p-4">
                    <div className="text-[11px] font-semibold text-slate-400 uppercase">
                      Expected Wait & Flow
                    </div>
                    <div className="mt-1 flex items-center gap-2 font-mono text-2xl font-bold text-slate-100">
                      <Clock className="h-5 w-5 text-sky-400" /> {assurance.expectedWaitMinutes} min
                    </div>
                    <div className="mt-1 font-mono text-[11px] text-slate-400">
                      +{assurance.projectedAtArrival.expectedChargeCompletions} chg · +
                      {assurance.projectedAtArrival.expectedTransferArrivals} xfer · -
                      {assurance.projectedAtArrival.expectedIncomingDemandMean} demand
                    </div>
                  </div>
                </div>

                <ul className="mt-4 space-y-1.5 rounded-lg border border-[#1A2742] bg-[#080F20] p-3 text-xs text-slate-300">
                  {assurance.explanation.map((line, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-400" />
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>
              </Panel>

              <Panel
                title="Smart Alternative Stations (Arrival-Time Re-Evaluated)"
                subtitle="Automatically adjusts ETA for detour travel time and re-evaluates compatibility + charging pipeline"
              >
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {assurance.alternatives.map((alt) => (
                    <div
                      key={alt.stationId}
                      onClick={() => onSelectStation(alt.stationId)}
                      className="cursor-pointer rounded-xl border border-[#1E2D4A] bg-[#080F20] p-3.5 transition hover:border-sky-400/60"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 font-semibold text-slate-100">
                          <Navigation className="h-3.5 w-3.5 text-sky-400" />
                          {alt.stationName}
                        </div>
                        <ArrowUpRight className="h-4 w-4 text-slate-400" />
                      </div>
                      <div className="mt-2 flex items-center justify-between font-mono text-xs">
                        <span className="text-slate-400">
                          +{alt.detourMinutes}m detour ({alt.distanceKm}km) · ETA {alt.adjustedEtaMinutes}m
                        </span>
                        <span
                          className={`font-bold ${
                            alt.swapProbability >= 0.8
                              ? 'text-emerald-300'
                              : alt.swapProbability >= 0.5
                                ? 'text-amber-300'
                                : 'text-rose-300'
                          }`}
                        >
                          {Math.round(alt.swapProbability * 100)}% prob
                        </span>
                      </div>
                      <div className="mt-1 font-mono text-[11px] text-slate-500">
                        Now: {alt.currentServiceable} · Arrival P50: {alt.projectedServiceableP50} · Wait {alt.expectedWaitMinutes}m
                      </div>
                    </div>
                  ))}
                </div>
              </Panel>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export function IncidentCentreScreen({
  state,
  onDecide,
  activeRole,
  busy,
}: {
  state: NetworkStatePayload;
  onDecide: (
    recId: string,
    decision: 'approve' | 'modify' | 'reject',
    modifiedQuantity?: number,
    note?: string,
  ) => void;
  activeRole: UserRole;
  busy: boolean;
}) {
  const [selectedId, setSelectedId] = useState<string>(
    state.recommendations[0]?.recommendationId ?? '',
  );
  const [modQty, setModQty] = useState<number>(2);
  const [operatorNote, setOperatorNote] = useState<string>('');

  const rec =
    state.recommendations.find((r) => r.recommendationId === selectedId) ?? state.recommendations[0];
  const incident = rec
    ? state.incidents.find((i) => i.incidentId === rec.incidentId)
    : state.incidents[0];

  useEffect(() => {
    if (rec) {
      setModQty(Math.max(1, rec.recommendedAction.quantity));
    }
  }, [rec?.recommendationId]);

  const canApprove = activeRole === 'network_ops_manager' || activeRole === 'executive_admin';

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold text-slate-100">
          Closed-Loop Incident Centre & Outcome Verification
        </h2>
        <p className="text-xs text-slate-400">
          Human-in-the-loop approval, modification, execution tracking, and predicted-vs-actual outcome verification
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <Panel
          className="xl:col-span-5"
          title={`Incident & Recommendation Queue (${state.recommendations.length})`}
        >
          {state.recommendations.length === 0 ? (
            <p className="text-xs text-slate-400">
              No active incidents. Trigger a scenario from Overview or Simulation Lab.
            </p>
          ) : (
            <div className="max-h-[560px] space-y-2.5 overflow-y-auto pr-1">
              {state.recommendations.map((r) => {
                const inc = state.incidents.find((i) => i.incidentId === r.incidentId);
                return (
                  <div
                    key={r.recommendationId}
                    onClick={() => setSelectedId(r.recommendationId)}
                    className={`cursor-pointer rounded-lg border p-3 transition ${
                      rec?.recommendationId === r.recommendationId
                        ? 'border-sky-400 bg-sky-500/15'
                        : 'border-[#1A2742] bg-[#080F20] hover:border-[#2C426B]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <SeverityBadge severity={r.severity} />
                      <span className="font-mono text-[10px] uppercase text-sky-300">
                        {r.status} · {r.stage}
                      </span>
                    </div>
                    <div className="mt-1.5 text-xs font-semibold text-slate-100">
                      {inc?.title ?? r.riskSummary}
                    </div>
                    <div className="mt-1 text-[11px] text-slate-400">
                      Plan: {r.recommendedAction.title}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Panel>

        <Panel
          className="xl:col-span-7"
          title={rec ? `${rec.recommendationId} · Orchestration Dossier` : 'No Incident Selected'}
          subtitle={incident ? `Owner Role: ${incident.ownerRole} · Detected Tick #${incident.detectedTick}` : undefined}
        >
          {rec && incident ? (
            <div className="space-y-4">
              <ClosedLoopPipelineBar activeStage={rec.stage} />

              <div className="rounded-lg border border-[#1E2D4A] bg-[#080F20] p-3.5 text-xs">
                <div className="flex items-center gap-2 font-semibold text-slate-100">
                  <AlertTriangle className="h-4 w-4 text-amber-400" />
                  Root-Cause Contributors ({rec.horizonMinutes}m horizon)
                </div>
                <ul className="mt-1.5 list-disc space-y-1 pl-5 text-slate-300">
                  {rec.contributingFactors.map((f, i) => (
                    <li key={i}>{f}</li>
                  ))}
                </ul>
              </div>

              <div className="rounded-lg border border-sky-500/35 bg-sky-500/10 p-3.5 text-xs">
                <div className="text-[11px] font-semibold text-sky-300 uppercase">
                  Recommended Intervention & Provenance
                </div>
                <div className="mt-1 text-sm font-semibold text-slate-100">
                  {rec.recommendedAction.title}
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2 font-mono text-[11px] text-slate-300 sm:grid-cols-3">
                  <span>Model: {rec.provenance.modelVersion}</span>
                  <span>Confidence: {Math.round(rec.provenance.confidenceScore * 100)}% ({rec.provenance.confidenceBand})</span>
                  <span>Rules: {rec.provenance.ruleVersion}</span>
                </div>

                {rec.status === 'pending_approval' && (
                  <div className="mt-3 space-y-2.5 border-t border-sky-500/20 pt-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="text-[11px] text-slate-300">
                        Qty:
                        <input
                          type="number"
                          min={1}
                          max={6}
                          value={modQty}
                          onChange={(e) => setModQty(Number(e.target.value))}
                          className="ml-1.5 w-14 rounded border border-[#24375A] bg-[#060B16] px-2 py-1 font-mono text-xs text-slate-100"
                        />
                      </label>
                      <input
                        value={operatorNote}
                        onChange={(e) => setOperatorNote(e.target.value)}
                        placeholder="Approval / modification note..."
                        className="flex-1 rounded border border-[#24375A] bg-[#060B16] px-2.5 py-1 text-xs text-slate-100"
                      />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        disabled={busy || !canApprove}
                        onClick={() => onDecide(rec.recommendationId, 'approve', undefined, operatorNote)}
                        className="inline-flex items-center gap-1.5 rounded-md bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-40"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Approve & Execute
                      </button>
                      <button
                        disabled={busy || !canApprove}
                        onClick={() => onDecide(rec.recommendationId, 'modify', modQty, operatorNote)}
                        className="rounded-md border border-sky-400 bg-sky-500/20 px-3 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/30 disabled:opacity-40"
                      >
                        Modify Qty & Execute
                      </button>
                      <button
                        disabled={busy || !canApprove}
                        onClick={() => onDecide(rec.recommendationId, 'reject', undefined, operatorNote)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-rose-500/40 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/10 disabled:opacity-40"
                      >
                        <XCircle className="h-3.5 w-3.5" /> Reject
                      </button>
                    </div>
                    {!canApprove && (
                      <div className="text-[11px] text-amber-300">
                        RBAC Guard: Current role ({activeRole}) is read-only for cross-station intervention approval.
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Outcome Verification Panel */}
              <div className="rounded-lg border border-[#1E2D4A] bg-[#080F20] p-3.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-200">
                    Outcome Verification (Predicted vs Actual)
                  </span>
                  <span className="rounded bg-[#111C33] px-2 py-0.5 font-mono text-[10px] uppercase text-sky-300">
                    {rec.executionOutcome.verdict}
                  </span>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2 font-mono sm:grid-cols-4">
                  <div>
                    <div className="text-[10px] text-slate-400">Predicted Post Stock</div>
                    <div className="text-slate-100">{rec.executionOutcome.predictedPostServiceable}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-400">Actual Post Stock</div>
                    <div className="text-emerald-300">
                      {rec.executionOutcome.actualPostServiceable ?? 'Awaiting horizon'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-400">Actual Stockouts</div>
                    <div className="text-slate-100">
                      {rec.executionOutcome.actualStockoutsAfter ?? 'Pending'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-400">Outcome Deviation</div>
                    <div className="text-sky-300">
                      {rec.executionOutcome.outcomeDeviation !== null
                        ? `${rec.executionOutcome.outcomeDeviation >= 0 ? '+' : ''}${rec.executionOutcome.outcomeDeviation}`
                        : 'Pending'}
                    </div>
                  </div>
                </div>
                {rec.executionOutcome.learningNote && (
                  <p className="mt-2 text-[11px] text-slate-400">{rec.executionOutcome.learningNote}</p>
                )}
              </div>

              {/* Incident Timeline */}
              <div>
                <div className="mb-1.5 text-[11px] font-semibold text-slate-400 uppercase">
                  Incident Timeline
                </div>
                <div className="space-y-1.5">
                  {incident.timeline.map((t, idx) => (
                    <div key={idx} className="flex items-start justify-between gap-2 rounded border border-[#182540] bg-[#080F20] px-2.5 py-1.5 text-[11px]">
                      <span className="text-slate-300">{t.message}</span>
                      <span className="shrink-0 font-mono text-[10px] text-slate-500">
                        T{t.tick} · {t.actor}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-400">No recommendation selected.</p>
          )}
        </Panel>
      </div>
    </div>
  );
}
