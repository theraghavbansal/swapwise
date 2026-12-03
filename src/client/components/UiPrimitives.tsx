import React, { useState } from 'react';
import type { BatteryState, ForecastBucket } from '../../shared/types.js';

export const STATE_META: Record<
  BatteryState,
  { label: string; badgeClass: string; barColor: string }
> = {
  available: {
    label: 'Available',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    barColor: '#10B981',
  },
  reserved: {
    label: 'Reserved',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    barColor: '#F59E0B',
  },
  charging: {
    label: 'Charging',
    badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
    barColor: '#38BDF8',
  },
  depleted: {
    label: 'Depleted',
    badgeClass: 'bg-slate-600/25 text-slate-300 border-slate-500/30',
    barColor: '#64748B',
  },
  in_transit: {
    label: 'In Transit',
    badgeClass: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
    barColor: '#818CF8',
  },
  inspection_hold: {
    label: 'Inspection Hold',
    badgeClass: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    barColor: '#F43F5E',
  },
  unavailable: {
    label: 'Unavailable',
    badgeClass: 'bg-red-500/15 text-red-300 border-red-500/30',
    barColor: '#EF4444',
  },
};

export function Panel({
  title,
  subtitle,
  rightAction,
  children,
  className = '',
}: {
  title?: string;
  subtitle?: string;
  rightAction?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`rounded-xl border border-[#1E2D4A] bg-[#0B1324]/95 shadow-[0_12px_32px_rgba(2,6,23,0.45)] ${className}`}
    >
      {(title || rightAction) && (
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1A2742] px-4 py-3">
          <div>
            {title && <h3 className="text-sm font-semibold tracking-tight text-slate-100">{title}</h3>}
            {subtitle && <p className="mt-0.5 text-xs text-slate-400">{subtitle}</p>}
          </div>
          {rightAction && <div className="flex items-center gap-2">{rightAction}</div>}
        </header>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

export function KpiCard({
  label,
  value,
  sublabel,
  tone = 'neutral',
  badge,
}: {
  label: string;
  value: string | number;
  sublabel: string;
  tone?: 'neutral' | 'good' | 'info' | 'warn' | 'critical';
  badge?: string;
}) {
  const accent =
    tone === 'good'
      ? 'border-l-emerald-400'
      : tone === 'info'
        ? 'border-l-sky-400'
        : tone === 'warn'
          ? 'border-l-amber-400'
          : tone === 'critical'
            ? 'border-l-rose-500'
            : 'border-l-slate-500';

  return (
    <div
      className={`rounded-xl border border-[#1E2D4A] border-l-2 ${accent} bg-[#0B1324] px-4 py-3.5 transition-colors hover:border-[#2C426B]`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium tracking-wider text-slate-400 uppercase">{label}</span>
        {badge && (
          <span className="rounded-full border border-[#24375A] bg-[#111C33] px-2 py-0.5 font-mono text-[10px] text-sky-300">
            {badge}
          </span>
        )}
      </div>
      <div className="mt-1.5 font-mono text-2xl font-semibold tracking-tight text-slate-50 tabular-nums">
        {value}
      </div>
      <div className="mt-1 text-xs text-slate-400">{sublabel}</div>
    </div>
  );
}

export function StateBadge({ state }: { state: BatteryState }) {
  const meta = STATE_META[state];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${meta.badgeClass}`}
    >
      <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: meta.barColor }} />
      {meta.label}
    </span>
  );
}

export function SeverityBadge({ severity }: { severity: 'critical' | 'high' | 'medium' | 'low' }) {
  const cls =
    severity === 'critical'
      ? 'bg-rose-500/15 text-rose-300 border-rose-500/40'
      : severity === 'high'
        ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
        : severity === 'medium'
          ? 'bg-sky-500/15 text-sky-300 border-sky-500/40'
          : 'bg-slate-500/15 text-slate-300 border-slate-500/40';
  return (
    <span className={`inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${cls}`}>
      {severity}
    </span>
  );
}

const LOOP_STAGES: Array<{ id: string; label: string }> = [
  { id: 'detect', label: 'Detect' },
  { id: 'predict', label: 'Predict' },
  { id: 'optimise', label: 'Optimise' },
  { id: 'approve', label: 'Approve' },
  { id: 'execute', label: 'Execute' },
  { id: 'verify', label: 'Verify' },
  { id: 'learn', label: 'Learn' },
];

export function ClosedLoopPipelineBar({ activeStage }: { activeStage: string }) {
  const activeIdx = LOOP_STAGES.findIndex((s) => s.id === activeStage);
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {LOOP_STAGES.map((stage, idx) => {
        const done = activeIdx >= idx;
        const current = activeIdx === idx;
        return (
          <React.Fragment key={stage.id}>
            <div
              className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-all ${
                current
                  ? 'border-sky-400 bg-sky-500/20 text-sky-200 shadow-[0_0_12px_rgba(56,189,248,0.25)]'
                  : done
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                    : 'border-[#1E2D4A] bg-[#091020] text-slate-500'
              }`}
            >
              {stage.label}
            </div>
            {idx < LOOP_STAGES.length - 1 && (
              <span className="text-xs text-slate-600">→</span>
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
}

/**
 * Interactive SVG Demand Forecast Chart with P10–P90 Uncertainty Ribbon,
 * Seasonal & Naive Baseline comparison, and Hover Tooltip.
 */
export function ForecastRibbonChart({
  buckets,
  height = 220,
}: {
  buckets: ForecastBucket[];
  height?: number;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  if (buckets.length === 0) return null;

  const width = 680;
  const padL = 40;
  const padR = 16;
  const padT = 18;
  const padB = 28;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const maxVal = Math.max(
    4,
    ...buckets.map((b) => Math.max(b.swapwiseP90, b.naiveMa, b.seasonalProfile)),
  );

  const xAt = (i: number) => padL + (i / Math.max(1, buckets.length - 1)) * plotW;
  const yAt = (v: number) => padT + plotH - (v / maxVal) * plotH;

  const p50Path = buckets
    .map((b, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(b.swapwiseP50).toFixed(1)}`)
    .join(' ');
  const naivePath = buckets
    .map((b, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(b.naiveMa).toFixed(1)}`)
    .join(' ');
  const seasonalPath = buckets
    .map((b, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(b.seasonalProfile).toFixed(1)}`)
    .join(' ');

  const upper = buckets.map((b, i) => `${xAt(i).toFixed(1)},${yAt(b.swapwiseP90).toFixed(1)}`);
  const lower = [...buckets]
    .reverse()
    .map((b, idx) => `${xAt(buckets.length - 1 - idx).toFixed(1)},${yAt(b.swapwiseP10).toFixed(1)}`);
  const ribbonPoints = [...upper, ...lower].join(' ');

  const hovered = hoverIdx !== null ? buckets[hoverIdx] : null;

  return (
    <div className="relative select-none">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full overflow-visible">
        {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
          const val = maxVal * frac;
          const y = yAt(val);
          return (
            <g key={frac}>
              <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="#17233C" strokeDasharray="3 3" />
              <text x={padL - 6} y={y + 3} textAnchor="end" className="fill-slate-500 font-mono text-[10px]">
                {val.toFixed(1)}
              </text>
            </g>
          );
        })}

        <polygon points={ribbonPoints} fill="rgba(56, 189, 248, 0.14)" />
        <path d={naivePath} fill="none" stroke="#94A3B8" strokeWidth="1.5" strokeDasharray="4 4" />
        <path d={seasonalPath} fill="none" stroke="#F59E0B" strokeWidth="1.5" strokeDasharray="2 3" />
        <path d={p50Path} fill="none" stroke="#38BDF8" strokeWidth="2.5" />

        {buckets.map((b, i) => (
          <g key={b.tick}>
            {b.surgeDetected && (
              <circle cx={xAt(i)} cy={yAt(b.swapwiseP50)} r={4.5} fill="#F43F5E" stroke="#060B16" strokeWidth={1.5} />
            )}
            {i % 2 === 0 && (
              <text
                x={xAt(i)}
                y={height - 6}
                textAnchor="middle"
                className="fill-slate-400 font-mono text-[10px]"
              >
                +{b.minutesAhead}m
              </text>
            )}
            <rect
              x={xAt(i) - plotW / (buckets.length * 2)}
              y={padT}
              width={plotW / buckets.length}
              height={plotH}
              fill="transparent"
              onMouseEnter={() => setHoverIdx(i)}
              onMouseLeave={() => setHoverIdx(null)}
            />
          </g>
        ))}

        {hoverIdx !== null && hovered && (
          <g>
            <line
              x1={xAt(hoverIdx)}
              y1={padT}
              x2={xAt(hoverIdx)}
              y2={padT + plotH}
              stroke="#38BDF8"
              strokeWidth="1"
              strokeDasharray="2 2"
            />
            <circle cx={xAt(hoverIdx)} cy={yAt(hovered.swapwiseP50)} r={4} fill="#38BDF8" />
          </g>
        )}
      </svg>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
        <div className="flex flex-wrap items-center gap-4">
          <span className="flex items-center gap-1.5">
            <span className="h-0.5 w-4 bg-sky-400" /> SWAPWISE P50 (P10–P90 band)
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-0.5 w-4 border-t border-dashed border-amber-400" /> Seasonal Profile
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-0.5 w-4 border-t border-dashed border-slate-400" /> Naive MA(4)
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-rose-500" /> Surge Flag
          </span>
        </div>
        {hovered && (
          <div className="rounded-md border border-[#24375A] bg-[#0E182E] px-2.5 py-1 font-mono text-[11px] text-slate-200">
            +{hovered.minutesAhead}m: SW={hovered.swapwiseP50} [{hovered.swapwiseP10}–{hovered.swapwiseP90}] · Seas={hovered.seasonalProfile} · MA={hovered.naiveMa}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Grouped SVG Bar Chart for Multi-Seed Benchmark & Sensitivity Curves
 */
export function BenchmarkGroupedChart({
  items,
  unit = '%',
  height = 190,
}: {
  items: Array<{ label: string; value: number; std?: number; color: string }>;
  unit?: string;
  height?: number;
}) {
  const width = 560;
  const padL = 42;
  const padR = 20;
  const padT = 22;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const maxV = Math.max(1, ...items.map((i) => i.value + (i.std ?? 0))) * 1.15;
  const barW = Math.min(68, plotW / Math.max(1, items.length) - 20);

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full">
      {[0, 0.25, 0.5, 0.75, 1].map((f) => {
        const v = maxV * f;
        const y = padT + plotH - (v / maxV) * plotH;
        return (
          <g key={f}>
            <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="#17233C" strokeDasharray="3 3" />
            <text x={padL - 6} y={y + 3} textAnchor="end" className="fill-slate-500 font-mono text-[10px]">
              {v.toFixed(1)}
            </text>
          </g>
        );
      })}
      {items.map((item, idx) => {
        const cx = padL + ((idx + 0.5) / items.length) * plotW;
        const h = (item.value / maxV) * plotH;
        const y = padT + plotH - h;
        const stdPx = ((item.std ?? 0) / maxV) * plotH;
        return (
          <g key={item.label}>
            <rect x={cx - barW / 2} y={y} width={barW} height={Math.max(2, h)} rx={5} fill={item.color} opacity={0.9} />
            {item.std !== undefined && item.std > 0 && (
              <g stroke="#E2E8F0" strokeWidth={1.5}>
                <line x1={cx} y1={Math.max(padT, y - stdPx)} x2={cx} y2={Math.min(padT + plotH, y + stdPx)} />
                <line x1={cx - 5} y1={Math.max(padT, y - stdPx)} x2={cx + 5} y2={Math.max(padT, y - stdPx)} />
                <line x1={cx - 5} y1={Math.min(padT + plotH, y + stdPx)} x2={cx + 5} y2={Math.min(padT + plotH, y + stdPx)} />
              </g>
            )}
            <text x={cx} y={y - 6} textAnchor="middle" className="fill-slate-100 font-mono text-[11px] font-semibold">
              {item.value.toFixed(2)}{unit}
            </text>
            <text x={cx} y={height - 10} textAnchor="middle" className="fill-slate-400 text-[10px]">
              {item.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
