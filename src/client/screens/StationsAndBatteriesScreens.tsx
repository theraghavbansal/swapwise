import { useMemo, useState } from 'react';
import { AlertCircle, BatteryCharging, CheckCircle, Search, ShieldAlert } from 'lucide-react';
import type {
  BatteryPack,
  BatteryState,
  CompatibilityClass,
  NetworkStatePayload,
  UserRole,
} from '../../shared/types.js';
import {
  ForecastRibbonChart,
  Panel,
  STATE_META,
  StateBadge,
} from '../components/UiPrimitives.js';

export function StationsScreen({
  state,
  selectedStationId,
  onSelectStation,
}: {
  state: NetworkStatePayload;
  selectedStationId: string;
  onSelectStation: (id: string) => void;
}) {
  const [zoneFilter, setZoneFilter] = useState<string>('all');
  const filtered = state.stations.filter((s) => zoneFilter === 'all' || s.zone === zoneFilter);
  const selected = state.stations.find((s) => s.stationId === selectedStationId) ?? state.stations[0];
  const chargingPlan = state.chargingPlans[selected.stationId];
  const forecast = state.forecastsByStation[selected.stationId] ?? [];
  const stationIncidents = state.incidents.filter((i) => i.stationId === selected.stationId);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">Station Intelligence (20 Synthetic Stations)</h2>
          <p className="text-xs text-slate-400">
            Reconciled inventory across 7 states, charger rack utilization, feeder limits, and station-level demand forecast
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {['all', 'transport_hub', 'market', 'commercial', 'industrial', 'residential'].map((z) => (
            <button
              key={z}
              onClick={() => setZoneFilter(z)}
              className={`rounded-md border px-2.5 py-1 text-xs capitalize ${
                zoneFilter === z
                  ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                  : 'border-[#1E2D4A] bg-[#0B1324] text-slate-400 hover:text-slate-200'
              }`}
            >
              {z.replace('_', ' ')}
            </button>
          ))}
        </div>
      </div>

      {/* 20-Station Matrix */}
      <Panel>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#1A2742] text-[11px] text-slate-400 uppercase">
                <th className="py-2.5 pr-3">Station</th>
                <th className="px-2 py-2.5">Zone</th>
                <th className="px-2 py-2.5">Status</th>
                <th className="px-2 py-2.5 text-right">Avail</th>
                <th className="px-2 py-2.5 text-right">Chg</th>
                <th className="px-2 py-2.5 text-right">Dep</th>
                <th className="px-2 py-2.5 text-right">Resv</th>
                <th className="px-2 py-2.5 text-right">Hold</th>
                <th className="px-2 py-2.5 text-right">Charger Util</th>
                <th className="px-2 py-2.5 text-right">Stockouts</th>
                <th className="pl-2 py-2.5 text-right">Avg Wait</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#131F36] font-mono">
              {filtered.map((s) => {
                const isSel = s.stationId === selected.stationId;
                return (
                  <tr
                    key={s.stationId}
                    onClick={() => onSelectStation(s.stationId)}
                    className={`cursor-pointer transition ${
                      isSel ? 'bg-sky-500/15' : 'hover:bg-[#101A30]'
                    }`}
                  >
                    <td className="py-2 pr-3 font-sans">
                      <div className="font-semibold text-slate-100">{s.code}</div>
                      <div className="text-[11px] text-slate-400">{s.name.split('·')[1]?.trim()}</div>
                    </td>
                    <td className="px-2 py-2 font-sans capitalize text-slate-300">{s.zone.replace('_', ' ')}</td>
                    <td className="px-2 py-2">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] uppercase ${
                          s.operatingStatus === 'open'
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : s.operatingStatus === 'restricted'
                              ? 'bg-amber-500/15 text-amber-300'
                              : 'bg-rose-500/15 text-rose-300'
                        }`}
                      >
                        {s.operatingStatus}
                      </span>
                    </td>
                    <td className="px-2 py-2 text-right font-semibold text-emerald-300">{s.inventoryByState.available}</td>
                    <td className="px-2 py-2 text-right text-sky-300">{s.inventoryByState.charging}</td>
                    <td className="px-2 py-2 text-right text-slate-300">{s.inventoryByState.depleted}</td>
                    <td className="px-2 py-2 text-right text-amber-300">{s.inventoryByState.reserved}</td>
                    <td className="px-2 py-2 text-right text-rose-300">{s.inventoryByState.inspection_hold}</td>
                    <td className="px-2 py-2 text-right text-slate-200">{s.serviceMetrics.chargerUtilizationPct}%</td>
                    <td className="px-2 py-2 text-right text-rose-300">{s.serviceMetrics.stockouts}</td>
                    <td className="pl-2 py-2 text-right text-slate-300">{s.serviceMetrics.avgWaitMinutes}m</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>

      {/* Selected Station Deep Dive */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <Panel
          className="xl:col-span-6"
          title={`${selected.name} · Charger Rack & Slot Allocation`}
          subtitle={`Feeder Limit: ${selected.feederCapKw} kW · Active Output: ${chargingPlan?.allocatedTotalKw ?? 0} kW`}
        >
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {selected.chargerSlots.map((slot) => {
              const pack = slot.occupiedBatteryId
                ? state.batteries.find((b) => b.batteryId === slot.occupiedBatteryId)
                : null;
              return (
                <div
                  key={slot.slotId}
                  className={`rounded-lg border p-3 ${
                    !slot.operational
                      ? 'border-rose-500/40 bg-rose-500/10'
                      : pack
                        ? 'border-sky-500/35 bg-[#091529]'
                        : 'border-[#1A2742] bg-[#080F20]'
                  }`}
                >
                  <div className="flex items-center justify-between font-mono text-xs">
                    <span className="font-semibold text-slate-200">{slot.slotId}</span>
                    <span className={slot.operational ? 'text-sky-300' : 'text-rose-300'}>
                      {slot.operational ? `${slot.allocatedPowerKw}/${slot.maxPowerKw} kW` : 'OFFLINE'}
                    </span>
                  </div>
                  {pack ? (
                    <div className="mt-2 space-y-1.5">
                      <div className="flex justify-between text-[11px] text-slate-300">
                        <span className="font-mono">{pack.batteryId} ({pack.compatibilityClass})</span>
                        <span className="font-mono font-semibold text-emerald-300">{pack.soc}% SoC</span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-slate-800">
                        <div className="h-full bg-sky-400" style={{ width: `${pack.soc}%` }} />
                      </div>
                      <div className="flex justify-between font-mono text-[10px] text-slate-400">
                        <span>Temp {pack.temperatureC}°C</span>
                        <span>SoH {pack.sohEstimate}%</span>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-2 text-[11px] text-slate-500">
                      {slot.operational ? 'Idle slot ready for assignment' : slot.faultReason}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </Panel>

        <Panel
          className="xl:col-span-6"
          title={`${selected.code} · Demand Forecast & Incident Log`}
          subtitle="Compatibility-aware demand expectations and recent station events"
        >
          <ForecastRibbonChart buckets={forecast} height={180} />
          {stationIncidents.length > 0 && (
            <div className="mt-3 space-y-2 border-t border-[#1A2742] pt-3">
              {stationIncidents.slice(0, 3).map((inc) => (
                <div key={inc.incidentId} className="rounded border border-[#1E2D4A] bg-[#080F20] p-2.5 text-xs">
                  <div className="font-semibold text-slate-200">{inc.title}</div>
                  <div className="text-[11px] text-slate-400">{inc.factors.join(' · ')}</div>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}

export function BatteriesScreen({
  state,
  activeRole,
  onToggleInspection,
  busy,
}: {
  state: NetworkStatePayload;
  activeRole: UserRole;
  onToggleInspection: (batteryId: string, action: 'place_hold' | 'clear_hold', note: string) => void;
  busy: boolean;
}) {
  const [search, setSearch] = useState('');
  const [stateFilter, setStateFilter] = useState<BatteryState | 'all'>('all');
  const [classFilter, setClassFilter] = useState<CompatibilityClass | 'all'>('all');
  const [onlyAnomalies, setOnlyAnomalies] = useState(false);
  const [selectedBatteryId, setSelectedBatteryId] = useState<string>(
    state.batteries.find((b) => b.anomalyFlags.length > 0)?.batteryId ?? state.batteries[0].batteryId,
  );
  const [inspectionNote, setInspectionNote] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.batteries.filter((b) => {
      if (stateFilter !== 'all' && b.state !== stateFilter) return false;
      if (classFilter !== 'all' && b.compatibilityClass !== classFilter) return false;
      if (onlyAnomalies && b.anomalyFlags.length === 0) return false;
      if (
        q &&
        !b.batteryId.toLowerCase().includes(q) &&
        !(b.stationId ?? 'in_transit').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [state.batteries, search, stateFilter, classFilter, onlyAnomalies]);

  const selected: BatteryPack =
    state.batteries.find((b) => b.batteryId === selectedBatteryId) ?? state.batteries[0];

  const canManageHold =
    activeRole === 'maintenance_engineer' ||
    activeRole === 'network_ops_manager' ||
    activeRole === 'executive_admin';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">
            Battery Intelligence & Lifecycle Registry ({state.batteries.length} Simulated Packs)
          </h2>
          <p className="text-xs text-slate-400">
            Traceable pack state, telemetry estimates, peer-cohort anomaly indicators, and human-gated inspection workflow
          </p>
        </div>
        <div className="flex items-center gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-200">
          <ShieldAlert className="h-4 w-4 shrink-0 text-amber-400" />
          Safety Guard: Telemetry & SoH are simulated review indicators — NOT a BMS certification.
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#1E2D4A] bg-[#0B1324] p-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-500" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search battery ID (e.g. BAT-0028) or station (STN-02)..."
            className="w-full rounded-lg border border-[#1E2D4A] bg-[#070D1B] py-1.5 pr-3 pl-8 text-xs text-slate-200 outline-none focus:border-sky-400"
          />
        </div>
        <select
          value={stateFilter}
          onChange={(e) => setStateFilter(e.target.value as BatteryState | 'all')}
          className="rounded-lg border border-[#1E2D4A] bg-[#070D1B] px-2.5 py-1.5 text-xs text-slate-200"
        >
          <option value="all">All 7 States</option>
          {(Object.keys(STATE_META) as BatteryState[]).map((st) => (
            <option key={st} value={st}>
              {STATE_META[st].label}
            </option>
          ))}
        </select>
        <select
          value={classFilter}
          onChange={(e) => setClassFilter(e.target.value as CompatibilityClass | 'all')}
          className="rounded-lg border border-[#1E2D4A] bg-[#070D1B] px-2.5 py-1.5 text-xs text-slate-200"
        >
          <option value="all">All Compatibility Classes</option>
          <option value="PACK-L2-48V">PACK-L2-48V</option>
          <option value="PACK-L3-72V">PACK-L3-72V</option>
          <option value="PACK-STD-60V">PACK-STD-60V</option>
        </select>
        <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
          <input
            type="checkbox"
            checked={onlyAnomalies}
            onChange={(e) => setOnlyAnomalies(e.target.checked)}
            className="accent-sky-400"
          />
          Review Flags Only ({state.batteries.filter((b) => b.anomalyFlags.length > 0).length})
        </label>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <Panel
          className="xl:col-span-7"
          title={`Matching Packs (${filtered.length})`}
          subtitle="Click any pack to inspect chronological lifecycle & telemetry evidence"
        >
          <div className="max-h-[520px] overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-[#0B1324]">
                <tr className="border-b border-[#1A2742] text-[11px] text-slate-400 uppercase">
                  <th className="py-2 pr-2">Battery ID</th>
                  <th className="px-2 py-2">Class</th>
                  <th className="px-2 py-2">Location</th>
                  <th className="px-2 py-2">State</th>
                  <th className="px-2 py-2 text-right">SoC</th>
                  <th className="px-2 py-2 text-right">SoH</th>
                  <th className="px-2 py-2 text-right">Temp</th>
                  <th className="pl-2 py-2 text-right">Flags</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#131F36] font-mono">
                {filtered.slice(0, 120).map((b) => (
                  <tr
                    key={b.batteryId}
                    onClick={() => setSelectedBatteryId(b.batteryId)}
                    className={`cursor-pointer transition ${
                      b.batteryId === selected.batteryId ? 'bg-sky-500/15' : 'hover:bg-[#101A30]'
                    }`}
                  >
                    <td className="py-2 pr-2 font-semibold text-slate-100">{b.batteryId}</td>
                    <td className="px-2 py-2 text-[11px] text-slate-300">{b.compatibilityClass}</td>
                    <td className="px-2 py-2 text-[11px] text-sky-300">
                      {b.stationId ?? `Transit (${b.activeTransferId})`}
                    </td>
                    <td className="px-2 py-2 font-sans">
                      <StateBadge state={b.state} />
                    </td>
                    <td className="px-2 py-2 text-right text-slate-200">{b.soc}%</td>
                    <td className="px-2 py-2 text-right text-slate-300">{b.sohEstimate}%</td>
                    <td
                      className={`px-2 py-2 text-right ${
                        b.temperatureC >= b.thermalLimitC - 2 ? 'text-rose-300 font-semibold' : 'text-slate-300'
                      }`}
                    >
                      {b.temperatureC}°C
                    </td>
                    <td className="pl-2 py-2 text-right">
                      {b.anomalyFlags.length > 0 ? (
                        <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] text-rose-300">
                          {b.anomalyFlags.length} FLAG
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-500">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>

        {/* Pack Lifecycle & Telemetry Inspector */}
        <Panel
          className="xl:col-span-5"
          title={`${selected.batteryId} · Lifecycle & Telemetry Inspector`}
          subtitle={`${selected.compatibilityClass} · ${selected.chemistry} · ${selected.cycleCount} cycles`}
          rightAction={<StateBadge state={selected.state} />}
        >
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2 font-mono text-xs">
              <div className="rounded-lg border border-[#1A2742] bg-[#080F20] p-2.5">
                <div className="text-[10px] text-slate-400">SoC / Cap</div>
                <div className="mt-1 text-sm font-semibold text-emerald-300">{selected.soc}%</div>
                <div className="text-[10px] text-slate-500">Max {selected.maxChargeKw}kW</div>
              </div>
              <div className="rounded-lg border border-[#1A2742] bg-[#080F20] p-2.5">
                <div className="text-[10px] text-slate-400">Est. SoH</div>
                <div className="mt-1 text-sm font-semibold text-sky-300">{selected.sohEstimate}%</div>
                <div className="text-[10px] text-slate-500">{selected.internalResistanceMohm} mΩ</div>
              </div>
              <div className="rounded-lg border border-[#1A2742] bg-[#080F20] p-2.5">
                <div className="text-[10px] text-slate-400">Telemetry (Sim)</div>
                <div className="mt-1 text-sm font-semibold text-slate-100">{selected.temperatureC}°C</div>
                <div className="text-[10px] text-slate-500">{selected.voltageV} V</div>
              </div>
            </div>

            <div className="rounded-lg border border-[#1A2742] bg-[#080F20] p-2.5 text-[11px] text-slate-400">
              <strong className="text-slate-200">SoH Estimation Provenance:</strong> {selected.sohMethod}
            </div>

            {selected.anomalyFlags.length > 0 ? (
              <div className="space-y-2">
                {selected.anomalyFlags.map((flag, idx) => (
                  <div key={idx} className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs">
                    <div className="flex items-center gap-1.5 font-semibold text-rose-200">
                      <AlertCircle className="h-4 w-4 text-rose-400" />
                      {flag.code} (Z = {flag.zScore})
                    </div>
                    <p className="mt-1 text-slate-200">{flag.evidence}</p>
                    <p className="mt-1.5 font-mono text-[10px] text-amber-300">{flag.disclaimer}</p>
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex items-center gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-2.5 text-xs text-emerald-200">
                <CheckCircle className="h-4 w-4 text-emerald-400" />
                Within peer-cohort thermal & impedance bounds (simulated telemetry).
              </div>
            )}

            {/* Human-Gated Inspection Action */}
            <div className="space-y-2 rounded-lg border border-[#1E2D4A] bg-[#080F20] p-3">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-200">
                <span>Qualified Inspection Workflow</span>
                <span className="font-mono text-[10px] text-slate-400">Role: {activeRole}</span>
              </div>
              <input
                value={inspectionNote}
                onChange={(e) => setInspectionNote(e.target.value)}
                placeholder="Inspection note / safety observation..."
                className="w-full rounded border border-[#1E2D4A] bg-[#060B16] px-2.5 py-1.5 text-xs text-slate-200 outline-none focus:border-sky-400"
              />
              <div className="flex gap-2">
                <button
                  disabled={busy || !canManageHold || selected.state === 'inspection_hold' || selected.state === 'in_transit'}
                  onClick={() => {
                    onToggleInspection(selected.batteryId, 'place_hold', inspectionNote || 'Manual inspection hold');
                    setInspectionNote('');
                  }}
                  className="flex-1 rounded-md bg-rose-500/90 py-1.5 text-xs font-semibold text-white hover:bg-rose-400 disabled:opacity-40"
                >
                  Place Inspection Hold
                </button>
                <button
                  disabled={busy || !canManageHold || selected.state !== 'inspection_hold'}
                  onClick={() => {
                    onToggleInspection(selected.batteryId, 'clear_hold', inspectionNote || 'Cleared after bench review');
                    setInspectionNote('');
                  }}
                  className="flex-1 rounded-md bg-emerald-500/90 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-40"
                >
                  Clear Inspection Hold
                </button>
              </div>
              {!canManageHold && (
                <div className="text-[11px] text-amber-300">
                  Switch role to Maintenance Engineer or Ops Manager in top bar to authorise holds.
                </div>
              )}
            </div>

            {/* Chronological Event History */}
            <div>
              <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                <BatteryCharging className="h-3.5 w-3.5 text-sky-400" /> Chronological Event Ledger
              </div>
              <div className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
                {[...selected.eventHistory].reverse().map((ev) => (
                  <div key={ev.eventId} className="rounded border border-[#182540] bg-[#080F20] p-2 text-[11px]">
                    <div className="flex items-center justify-between font-mono text-sky-300">
                      <span>{ev.eventType}</span>
                      <span className="text-slate-500">Tick {ev.tick} · SoC {ev.socAfter}%</span>
                    </div>
                    <div className="mt-0.5 text-slate-300">{ev.note}</div>
                    <div className="mt-0.5 font-mono text-[10px] text-slate-500">
                      {ev.fromState} → {ev.toState} · Actor: {ev.actor}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </Panel>
      </div>
    </div>
  );
}
