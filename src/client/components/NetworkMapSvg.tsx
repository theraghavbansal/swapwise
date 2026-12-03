import type {
  ActiveTransfer,
  ClosedLoopRecommendation,
  CompatibilityClass,
  DemandZone,
  IncidentRecord,
  Station,
  TransferLink,
} from '../../shared/types.js';

const ZONE_META: Record<DemandZone, { label: string; color: string; bg: string; cx: number; cy: number }> = {
  transport_hub: { label: 'Transport Hubs', color: '#38BDF8', bg: 'rgba(56,189,248,0.06)', cx: 340, cy: 230 },
  market: { label: 'Market Corridors', color: '#F59E0B', bg: 'rgba(245,158,11,0.05)', cx: 430, cy: 170 },
  commercial: { label: 'Commercial Districts', color: '#818CF8', bg: 'rgba(129,140,248,0.05)', cx: 380, cy: 400 },
  industrial: { label: 'Industrial / Freight', color: '#10B981', bg: 'rgba(16,185,129,0.05)', cx: 560, cy: 250 },
  residential: { label: 'Residential Zones', color: '#94A3B8', bg: 'rgba(148,163,184,0.04)', cx: 740, cy: 320 },
};

export function NetworkMapSvg({
  stations,
  links,
  activeTransfers,
  incidents,
  recommendations,
  selectedStationId,
  onSelectStation,
  filterClass,
}: {
  stations: Station[];
  links: TransferLink[];
  activeTransfers: ActiveTransfer[];
  incidents: IncidentRecord[];
  recommendations: ClosedLoopRecommendation[];
  selectedStationId: string;
  onSelectStation: (stationId: string) => void;
  filterClass: CompatibilityClass | 'ALL';
}) {
  const stationMap = new Map(stations.map((s) => [s.stationId, s]));

  // Deduplicate bidirectional links for visual rendering
  const renderedPairs = new Set<string>();
  const uniqueLinks = links.filter((l) => {
    const pairKey = [l.fromStationId, l.toStationId].sort().join('::');
    if (renderedPairs.has(pairKey)) return false;
    renderedPairs.add(pairKey);
    return true;
  });

  const activeRouteKeys = new Set(
    activeTransfers
      .filter((t) => t.status === 'in_transit')
      .map((t) => `${t.fromStationId}->${t.toStationId}`),
  );

  const proposedRouteKeys = new Set(
    recommendations
      .filter((r) => r.status === 'pending_approval' && r.recommendedAction.sourceStationId)
      .map((r) => `${r.recommendedAction.sourceStationId}->${r.recommendedAction.targetStationId}`),
  );

  const incidentStationSeverity = new Map<string, 'critical' | 'high' | 'medium'>();
  for (const inc of incidents) {
    if (inc.status === 'open' || inc.status === 'mitigating') {
      const prev = incidentStationSeverity.get(inc.stationId);
      if (!prev || inc.severity === 'critical' || (inc.severity === 'high' && prev === 'medium')) {
        incidentStationSeverity.set(inc.stationId, inc.severity);
      }
    }
  }

  return (
    <div className="relative overflow-hidden rounded-xl border border-[#1E2D4A] bg-[#070E1E]">
      <svg viewBox="0 0 960 570" className="h-auto w-full select-none">
        <defs>
          <pattern id="gridPattern" width="40" height="40" patternUnits="userSpaceOnUse">
            <path d="M 40 0 L 0 0 0 40" fill="none" stroke="#101D36" strokeWidth="1" />
          </pattern>
          <marker
            id="arrowActive"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="5"
            markerHeight="5"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#38BDF8" />
          </marker>
          <marker
            id="arrowProposed"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="5"
            markerHeight="5"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#F59E0B" />
          </marker>
        </defs>

        <rect width="960" height="570" fill="url(#gridPattern)" />

        {/* Subtle synthetic zone backdrop halos */}
        <ellipse cx="320" cy="220" rx="235" ry="145" fill={ZONE_META.transport_hub.bg} stroke="#16294A" strokeDasharray="5 5" />
        <ellipse cx="480" cy="180" rx="210" ry="120" fill={ZONE_META.market.bg} stroke="#2A2721" strokeDasharray="5 5" />
        <ellipse cx="350" cy="410" rx="230" ry="115" fill={ZONE_META.commercial.bg} stroke="#1D2246" strokeDasharray="5 5" />
        <ellipse cx="590" cy="240" rx="220" ry="170" fill={ZONE_META.industrial.bg} stroke="#14322B" strokeDasharray="5 5" />
        <ellipse cx="775" cy="310" rx="160" ry="200" fill={ZONE_META.residential.bg} stroke="#1E293B" strokeDasharray="5 5" />

        {/* Road transfer corridor edges */}
        {uniqueLinks.map((l) => {
          const from = stationMap.get(l.fromStationId);
          const to = stationMap.get(l.toStationId);
          if (!from || !to) return null;
          return (
            <line
              key={l.linkId}
              x1={from.coordinates.x}
              y1={from.coordinates.y}
              x2={to.coordinates.x}
              y2={to.coordinates.y}
              stroke={l.disrupted ? '#EF4444' : '#1E3256'}
              strokeWidth={l.disrupted ? 2.2 : 1.3}
              strokeDasharray={l.disrupted ? '5 4' : undefined}
              opacity={l.disrupted ? 0.85 : 0.7}
            />
          );
        })}

        {/* Proposed transfer overlays (amber dashed) */}
        {Array.from(proposedRouteKeys).map((key) => {
          const [fromId, toId] = key.split('->');
          const from = stationMap.get(fromId);
          const to = stationMap.get(toId);
          if (!from || !to) return null;
          return (
            <line
              key={`prop-${key}`}
              x1={from.coordinates.x}
              y1={from.coordinates.y}
              x2={to.coordinates.x}
              y2={to.coordinates.y}
              stroke="#F59E0B"
              strokeWidth={2.5}
              strokeDasharray="6 4"
              markerEnd="url(#arrowProposed)"
              opacity={0.9}
            />
          );
        })}

        {/* Live executing in-transit transfers (electric blue glowing line + pack badge) */}
        {activeTransfers
          .filter((t) => t.status === 'in_transit')
          .map((tr) => {
            const from = stationMap.get(tr.fromStationId);
            const to = stationMap.get(tr.toStationId);
            if (!from || !to) return null;
            const mx = (from.coordinates.x + to.coordinates.x) / 2;
            const my = (from.coordinates.y + to.coordinates.y) / 2;
            return (
              <g key={tr.transferId}>
                <line
                  x1={from.coordinates.x}
                  y1={from.coordinates.y}
                  x2={to.coordinates.x}
                  y2={to.coordinates.y}
                  stroke="#38BDF8"
                  strokeWidth={3.2}
                  markerEnd="url(#arrowActive)"
                />
                <rect x={mx - 24} y={my - 11} width={48} height={20} rx={10} fill="#0EA5E9" />
                <text x={mx} y={my + 3} textAnchor="middle" className="fill-slate-950 font-mono text-[10px] font-bold">
                  +{tr.batteryIds.length} IN TR
                </text>
              </g>
            );
          })}

        {/* 20 Station Nodes */}
        {stations.map((st) => {
          const isSelected = st.stationId === selectedStationId;
          const incSev = incidentStationSeverity.get(st.stationId);
          const availCount =
            filterClass === 'ALL'
              ? st.inventoryByState.available
              : st.inventoryByClassAndState[filterClass].available;
          const chargingCount =
            filterClass === 'ALL'
              ? st.inventoryByState.charging
              : st.inventoryByClassAndState[filterClass].charging;

          const nodeColor =
            st.operatingStatus === 'closed'
              ? '#EF4444'
              : incSev === 'critical'
                ? '#F43F5E'
                : incSev === 'high' || st.operatingStatus === 'restricted'
                  ? '#F59E0B'
                  : availCount >= 5
                    ? '#10B981'
                    : '#38BDF8';

          const isHighlightedTransferEndpoint =
            Array.from(activeRouteKeys).some((k) => k.includes(st.stationId)) ||
            Array.from(proposedRouteKeys).some((k) => k.includes(st.stationId));

          return (
            <g
              key={st.stationId}
              transform={`translate(${st.coordinates.x}, ${st.coordinates.y})`}
              onClick={() => onSelectStation(st.stationId)}
              className="cursor-pointer"
            >
              {(incSev === 'critical' || incSev === 'high') && (
                <circle
                  r={27}
                  fill="none"
                  stroke={incSev === 'critical' ? '#F43F5E' : '#F59E0B'}
                  strokeWidth={1.6}
                  strokeDasharray="4 3"
                  opacity={0.85}
                />
              )}
              {isSelected && (
                <circle
                  r={31}
                  fill="rgba(56, 189, 248, 0.12)"
                  stroke="#38BDF8"
                  strokeWidth={2}
                />
              )}
              <circle
                r={isHighlightedTransferEndpoint ? 21 : 19}
                fill="#0D172D"
                stroke={nodeColor}
                strokeWidth={isSelected ? 3 : 2.3}
              />
              <text
                y={-2}
                textAnchor="middle"
                className="fill-slate-100 font-mono text-[11px] font-bold"
              >
                {availCount}
              </text>
              <text
                y={10}
                textAnchor="middle"
                className="fill-sky-300 font-mono text-[8.5px]"
              >
                +{chargingCount}c
              </text>
              <rect
                x={-30}
                y={22}
                width={60}
                height={16}
                rx={4}
                fill={isSelected ? '#1E3A5F' : '#0A1222'}
                stroke={isSelected ? '#38BDF8' : '#1E2D4A'}
                strokeWidth={0.8}
              />
              <text
                y={33}
                textAnchor="middle"
                className="fill-slate-200 font-mono text-[9.5px] font-semibold"
              >
                {st.code}
              </text>
            </g>
          );
        })}
      </svg>

      {/* Map Legend */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#1A2742] bg-[#080F20] px-4 py-2.5 text-[11px] text-slate-400">
        <div className="flex flex-wrap items-center gap-4">
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" /> Healthy Reserve
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-amber-400" /> Warning / Restricted
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-rose-500" /> Projected Shortage / Closed
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-0.5 w-5 bg-sky-400" /> Active Transfer
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-0.5 w-5 border-t-2 border-dashed border-amber-400" /> Proposed Transfer
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-0.5 w-5 border-t-2 border-dashed border-rose-500" /> Disrupted Link
          </span>
        </div>
        <span className="font-mono text-[10px] text-slate-500">
          Node format: Serviceable Avail / +Charging · Synthetic 20-Station Metro Grid
        </span>
      </div>
    </div>
  );
}
