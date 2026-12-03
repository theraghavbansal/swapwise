import { emptyStateRecord, reconcileStationInventories } from './integrity.js';
import { SeededRng } from './rng.js';
export const TICK_MINUTES = 15;
export const BASE_START_EPOCH_MS = Date.UTC(2027, 0, 16, 12, 0, 0); // 16 Jan 2027 12:00 UTC -> 17:30 IST
export const TOTAL_BATTERIES = 320;
export function tickToTimestampIso(tick) {
    return new Date(BASE_START_EPOCH_MS + tick * TICK_MINUTES * 60_000).toISOString();
}
export function tickToIstLabel(tick) {
    const istMs = BASE_START_EPOCH_MS + tick * TICK_MINUTES * 60_000 + 330 * 60_000;
    const d = new Date(istMs);
    const hh = String(d.getUTCHours()).padStart(2, '0');
    const mm = String(d.getUTCMinutes()).padStart(2, '0');
    const dayOffset = Math.floor((istMs - (BASE_START_EPOCH_MS + 330 * 60_000)) / (24 * 3600 * 1000));
    return `Day ${dayOffset + 1} · ${hh}:${mm} IST`;
}
export function tickHourIst(tick) {
    const istMs = BASE_START_EPOCH_MS + tick * TICK_MINUTES * 60_000 + 330 * 60_000;
    return new Date(istMs).getUTCHours();
}
const STATION_SPECS = [
    {
        id: 'STN-01',
        code: 'STN-A',
        name: 'Station A · Central Hub Depot',
        zone: 'transport_hub',
        x: 245,
        y: 255,
        lat: 28.618,
        lng: 77.211,
        slots: 7,
        slotKw: 7.0,
        feederKw: 42,
        demandScale: 1.05,
        classMix: { 'PACK-L2-48V': 0.48, 'PACK-L3-72V': 0.32, 'PACK-STD-60V': 0.2 },
    },
    {
        id: 'STN-02',
        code: 'STN-B',
        name: 'Station B · Metro North Interchange',
        zone: 'transport_hub',
        x: 425,
        y: 205,
        lat: 28.634,
        lng: 77.239,
        slots: 6,
        slotKw: 6.6,
        feederKw: 34,
        demandScale: 1.35,
        classMix: { 'PACK-L2-48V': 0.45, 'PACK-L3-72V': 0.35, 'PACK-STD-60V': 0.2 },
    },
    {
        id: 'STN-03',
        code: 'STN-C',
        name: 'Station C · Sector 18 Market Plaza',
        zone: 'market',
        x: 610,
        y: 230,
        lat: 28.571,
        lng: 77.321,
        slots: 6,
        slotKw: 6.6,
        feederKw: 34,
        demandScale: 1.25,
        classMix: { 'PACK-L2-48V': 0.55, 'PACK-L3-72V': 0.25, 'PACK-STD-60V': 0.2 },
    },
    {
        id: 'STN-04',
        code: 'STN-D',
        name: 'Station D · Okhla Logistics Park',
        zone: 'industrial',
        x: 565,
        y: 395,
        lat: 28.538,
        lng: 77.274,
        slots: 7,
        slotKw: 8.5,
        feederKw: 48,
        demandScale: 1.15,
        classMix: { 'PACK-L2-48V': 0.25, 'PACK-L3-72V': 0.58, 'PACK-STD-60V': 0.17 },
    },
    {
        id: 'STN-05',
        code: 'STN-E',
        name: 'Station E · Cyber Boulevard East',
        zone: 'commercial',
        x: 345,
        y: 355,
        lat: 28.496,
        lng: 77.091,
        slots: 5,
        slotKw: 6.6,
        feederKw: 29,
        demandScale: 1.0,
        classMix: { 'PACK-L2-48V': 0.5, 'PACK-L3-72V': 0.2, 'PACK-STD-60V': 0.3 },
    },
    {
        id: 'STN-06',
        code: 'STN-F',
        name: 'Station F · Old Town Bazaar Gate',
        zone: 'market',
        x: 490,
        y: 115,
        lat: 28.654,
        lng: 77.232,
        slots: 5,
        slotKw: 6.0,
        feederKw: 26,
        demandScale: 1.2,
        classMix: { 'PACK-L2-48V': 0.52, 'PACK-L3-72V': 0.33, 'PACK-STD-60V': 0.15 },
    },
    {
        id: 'STN-07',
        code: 'STN-G',
        name: 'Station G · Rohini Residential West',
        zone: 'residential',
        x: 135,
        y: 120,
        lat: 28.704,
        lng: 77.102,
        slots: 5,
        slotKw: 5.5,
        feederKw: 24,
        demandScale: 0.85,
        classMix: { 'PACK-L2-48V': 0.45, 'PACK-L3-72V': 0.2, 'PACK-STD-60V': 0.35 },
    },
    {
        id: 'STN-08',
        code: 'STN-H',
        name: 'Station H · Dwarka Transit Terminal',
        zone: 'transport_hub',
        x: 95,
        y: 340,
        lat: 28.592,
        lng: 77.046,
        slots: 6,
        slotKw: 7.0,
        feederKw: 36,
        demandScale: 1.1,
        classMix: { 'PACK-L2-48V': 0.4, 'PACK-L3-72V': 0.4, 'PACK-STD-60V': 0.2 },
    },
    {
        id: 'STN-09',
        code: 'STN-I',
        name: 'Station I · South Extension Arcade',
        zone: 'commercial',
        x: 410,
        y: 445,
        lat: 28.567,
        lng: 77.221,
        slots: 5,
        slotKw: 6.6,
        feederKw: 29,
        demandScale: 1.0,
        classMix: { 'PACK-L2-48V': 0.54, 'PACK-L3-72V': 0.22, 'PACK-STD-60V': 0.24 },
    },
    {
        id: 'STN-10',
        code: 'STN-J',
        name: 'Station J · Patparganj Industrial Zone',
        zone: 'industrial',
        x: 745,
        y: 185,
        lat: 28.634,
        lng: 77.311,
        slots: 6,
        slotKw: 8.0,
        feederKw: 42,
        demandScale: 1.05,
        classMix: { 'PACK-L2-48V': 0.28, 'PACK-L3-72V': 0.56, 'PACK-STD-60V': 0.16 },
    },
    {
        id: 'STN-11',
        code: 'STN-K',
        name: 'Station K · Mayur Vihar Phase II',
        zone: 'residential',
        x: 735,
        y: 325,
        lat: 28.609,
        lng: 77.303,
        slots: 4,
        slotKw: 5.5,
        feederKw: 22,
        demandScale: 0.8,
        classMix: { 'PACK-L2-48V': 0.45, 'PACK-L3-72V': 0.25, 'PACK-STD-60V': 0.3 },
    },
    {
        id: 'STN-12',
        code: 'STN-L',
        name: 'Station L · Azadpur Freight Junction',
        zone: 'industrial',
        x: 315,
        y: 95,
        lat: 28.707,
        lng: 77.178,
        slots: 7,
        slotKw: 8.5,
        feederKw: 46,
        demandScale: 1.15,
        classMix: { 'PACK-L2-48V': 0.22, 'PACK-L3-72V': 0.62, 'PACK-STD-60V': 0.16 },
    },
    {
        id: 'STN-13',
        code: 'STN-M',
        name: 'Station M · Karol Bagh Retail Spine',
        zone: 'market',
        x: 275,
        y: 180,
        lat: 28.651,
        lng: 77.191,
        slots: 5,
        slotKw: 6.6,
        feederKw: 30,
        demandScale: 1.18,
        classMix: { 'PACK-L2-48V': 0.56, 'PACK-L3-72V': 0.28, 'PACK-STD-60V': 0.16 },
    },
    {
        id: 'STN-14',
        code: 'STN-N',
        name: 'Station N · Janakpuri District Centre',
        zone: 'commercial',
        x: 165,
        y: 235,
        lat: 28.628,
        lng: 77.081,
        slots: 5,
        slotKw: 6.0,
        feederKw: 28,
        demandScale: 0.95,
        classMix: { 'PACK-L2-48V': 0.48, 'PACK-L3-72V': 0.26, 'PACK-STD-60V': 0.26 },
    },
    {
        id: 'STN-15',
        code: 'STN-O',
        name: 'Station O · Saket Commercial Plaza',
        zone: 'commercial',
        x: 370,
        y: 515,
        lat: 28.524,
        lng: 77.206,
        slots: 5,
        slotKw: 6.6,
        feederKw: 30,
        demandScale: 0.92,
        classMix: { 'PACK-L2-48V': 0.5, 'PACK-L3-72V': 0.24, 'PACK-STD-60V': 0.26 },
    },
    {
        id: 'STN-16',
        code: 'STN-P',
        name: 'Station P · Indirapuram Green Park',
        zone: 'residential',
        x: 860,
        y: 130,
        lat: 28.641,
        lng: 77.371,
        slots: 4,
        slotKw: 5.5,
        feederKw: 22,
        demandScale: 0.78,
        classMix: { 'PACK-L2-48V': 0.42, 'PACK-L3-72V': 0.23, 'PACK-STD-60V': 0.35 },
    },
    {
        id: 'STN-17',
        code: 'STN-Q',
        name: 'Station Q · Noida Sector 62 Tech Corridor',
        zone: 'commercial',
        x: 870,
        y: 265,
        lat: 28.627,
        lng: 77.365,
        slots: 6,
        slotKw: 7.0,
        feederKw: 38,
        demandScale: 1.12,
        classMix: { 'PACK-L2-48V': 0.52, 'PACK-L3-72V': 0.22, 'PACK-STD-60V': 0.26 },
    },
    {
        id: 'STN-18',
        code: 'STN-R',
        name: 'Station R · Sarita Vihar Depot',
        zone: 'residential',
        x: 685,
        y: 470,
        lat: 28.532,
        lng: 77.294,
        slots: 5,
        slotKw: 5.5,
        feederKw: 25,
        demandScale: 0.84,
        classMix: { 'PACK-L2-48V': 0.44, 'PACK-L3-72V': 0.3, 'PACK-STD-60V': 0.26 },
    },
    {
        id: 'STN-19',
        code: 'STN-S',
        name: 'Station S · Anand Vihar Terminal',
        zone: 'transport_hub',
        x: 630,
        y: 105,
        lat: 28.647,
        lng: 77.316,
        slots: 6,
        slotKw: 7.2,
        feederKw: 38,
        demandScale: 1.22,
        classMix: { 'PACK-L2-48V': 0.4, 'PACK-L3-72V': 0.42, 'PACK-STD-60V': 0.18 },
    },
    {
        id: 'STN-20',
        code: 'STN-T',
        name: 'Station T · Mehrauli Wholesale Market',
        zone: 'market',
        x: 215,
        y: 465,
        lat: 28.521,
        lng: 77.177,
        slots: 5,
        slotKw: 6.0,
        feederKw: 27,
        demandScale: 0.96,
        classMix: { 'PACK-L2-48V': 0.5, 'PACK-L3-72V': 0.32, 'PACK-STD-60V': 0.18 },
    },
];
function zoneHourlyCurve(zone) {
    // 24 hourly multipliers (requests per 15-min interval before station demandScale)
    switch (zone) {
        case 'transport_hub':
            return [
                0.5, 0.4, 0.35, 0.35, 0.6, 1.1, 1.8, 2.5, 2.9, 2.5, 1.9, 1.8,
                2.0, 1.9, 1.8, 2.0, 2.4, 3.1, 3.4, 3.0, 2.3, 1.6, 1.1, 0.7,
            ];
        case 'market':
            return [
                0.35, 0.3, 0.25, 0.25, 0.45, 0.85, 1.3, 1.7, 2.2, 2.6, 2.8, 2.6,
                2.3, 2.1, 2.2, 2.4, 2.7, 2.9, 3.0, 2.6, 1.9, 1.3, 0.8, 0.5,
            ];
        case 'commercial':
            return [
                0.3, 0.25, 0.2, 0.2, 0.3, 0.6, 1.1, 1.8, 2.5, 2.6, 2.2, 2.1,
                2.3, 2.2, 2.0, 2.1, 2.4, 2.7, 2.6, 2.0, 1.4, 0.9, 0.6, 0.4,
            ];
        case 'industrial':
            return [
                0.6, 0.5, 0.45, 0.5, 0.9, 1.8, 2.5, 2.2, 1.7, 1.6, 1.7, 1.8,
                1.9, 2.3, 2.6, 2.1, 1.8, 2.0, 2.2, 1.9, 1.6, 1.7, 1.3, 0.85,
            ];
        case 'residential':
            return [
                0.3, 0.25, 0.2, 0.2, 0.4, 0.9, 1.7, 2.4, 2.3, 1.5, 1.1, 1.0,
                1.1, 1.0, 1.1, 1.3, 1.6, 2.0, 2.5, 2.7, 2.2, 1.5, 0.9, 0.5,
            ];
    }
}
const EDGE_PAIRS = [
    ['STN-01', 'STN-02', 6],
    ['STN-01', 'STN-05', 5],
    ['STN-01', 'STN-13', 4],
    ['STN-01', 'STN-14', 5],
    ['STN-02', 'STN-03', 6],
    ['STN-02', 'STN-06', 4],
    ['STN-02', 'STN-13', 5],
    ['STN-02', 'STN-05', 6],
    ['STN-03', 'STN-04', 6],
    ['STN-03', 'STN-10', 5],
    ['STN-03', 'STN-11', 5],
    ['STN-04', 'STN-05', 7],
    ['STN-04', 'STN-09', 5],
    ['STN-04', 'STN-11', 6],
    ['STN-04', 'STN-18', 5],
    ['STN-05', 'STN-08', 7],
    ['STN-05', 'STN-09', 4],
    ['STN-05', 'STN-20', 6],
    ['STN-06', 'STN-12', 6],
    ['STN-06', 'STN-13', 5],
    ['STN-06', 'STN-19', 5],
    ['STN-07', 'STN-12', 6],
    ['STN-07', 'STN-13', 6],
    ['STN-07', 'STN-14', 5],
    ['STN-08', 'STN-14', 5],
    ['STN-08', 'STN-20', 6],
    ['STN-09', 'STN-15', 4],
    ['STN-09', 'STN-20', 6],
    ['STN-10', 'STN-11', 4],
    ['STN-10', 'STN-16', 5],
    ['STN-10', 'STN-17', 5],
    ['STN-10', 'STN-19', 5],
    ['STN-11', 'STN-17', 5],
    ['STN-11', 'STN-18', 6],
    ['STN-12', 'STN-13', 4],
    ['STN-15', 'STN-18', 7],
    ['STN-15', 'STN-20', 5],
    ['STN-16', 'STN-17', 4],
    ['STN-16', 'STN-19', 7],
    ['STN-17', 'STN-18', 7],
];
export function buildSyntheticNetwork(seed) {
    const rng = new SeededRng(seed);
    // 1. Create 20 stations with 24 hours (96 x 15-min intervals) of causal historical demand
    const stations = STATION_SPECS.map((spec) => {
        const baseCurve = zoneHourlyCurve(spec.zone).map((v) => Number((v * spec.demandScale).toFixed(2)));
        const chargerSlots = Array.from({ length: spec.slots }, (_, idx) => ({
            slotId: `${spec.id}-CHG-${idx + 1}`,
            stationId: spec.id,
            maxPowerKw: spec.slotKw,
            operational: true,
            occupiedBatteryId: null,
            allocatedPowerKw: 0,
            estimatedCompletionTick: null,
            faultReason: null,
        }));
        const demandHistory = [];
        let totalRequests = 0;
        let fulfilledSwaps = 0;
        let stockouts = 0;
        let totalWait = 0;
        // Populate ticks -96 .. -1 as realistic historical telemetry before current tick 0
        for (let t = -96; t < 0; t++) {
            const hour = tickHourIst(t);
            const expected = baseCurve[hour];
            const byClass = {
                'PACK-L2-48V': rng.poisson(expected * spec.classMix['PACK-L2-48V']),
                'PACK-L3-72V': rng.poisson(expected * spec.classMix['PACK-L3-72V']),
                'PACK-STD-60V': rng.poisson(expected * spec.classMix['PACK-STD-60V']),
            };
            const req = byClass['PACK-L2-48V'] + byClass['PACK-L3-72V'] + byClass['PACK-STD-60V'];
            const miss = req > 4 && rng.next() < 0.05 ? 1 : 0;
            const done = Math.max(0, req - miss);
            const wait = req > 0 ? Number((1.4 + rng.range(0, 2.2) + miss * 5.5).toFixed(1)) : 0;
            totalRequests += req;
            fulfilledSwaps += done;
            stockouts += miss;
            totalWait += wait * req;
            demandHistory.push({
                tick: t,
                timestampIso: tickToTimestampIso(t),
                byClass,
                totalRequests: req,
                fulfilledSwaps: done,
                stockouts: miss,
                avgWaitMinutes: wait,
            });
        }
        return {
            stationId: spec.id,
            code: spec.code,
            name: spec.name,
            zone: spec.zone,
            coordinates: { x: spec.x, y: spec.y, lat: spec.lat, lng: spec.lng },
            operatingStatus: 'open',
            supportedClasses: ['PACK-L2-48V', 'PACK-L3-72V', 'PACK-STD-60V'],
            minReserveByClass: {
                'PACK-L2-48V': spec.demandScale >= 1.15 ? 3 : 2,
                'PACK-L3-72V': spec.classMix['PACK-L3-72V'] >= 0.4 ? 3 : 2,
                'PACK-STD-60V': 1,
            },
            chargerSlots,
            feederCapKw: spec.feederKw,
            baseHourlyProfile: baseCurve,
            classMix: spec.classMix,
            inventoryByState: emptyStateRecord(),
            inventoryByClassAndState: {
                'PACK-L2-48V': emptyStateRecord(),
                'PACK-L3-72V': emptyStateRecord(),
                'PACK-STD-60V': emptyStateRecord(),
            },
            demandHistory,
            serviceMetrics: {
                totalRequests,
                fulfilledSwaps,
                stockouts,
                totalWaitMinutes: Number(totalWait.toFixed(1)),
                avgWaitMinutes: totalRequests > 0 ? Number((totalWait / totalRequests).toFixed(2)) : 0,
                chargerUtilizationPct: 58,
            },
            activeFaults: [],
        };
    });
    // 2. Build bidirectional transfer links
    const links = [];
    for (const [a, b, baseKm] of EDGE_PAIRS) {
        const travelMinutes = Math.round(baseKm * 3.1 + 4);
        const travelTicks = Math.max(1, Math.round(travelMinutes / TICK_MINUTES));
        const maxPacksPerDispatch = baseKm <= 5 ? 6 : 5;
        const costPerPack = Number((1.8 + baseKm * 0.45).toFixed(2));
        links.push({
            linkId: `LNK-${a}-${b}`,
            fromStationId: a,
            toStationId: b,
            distanceKm: baseKm,
            travelTicks,
            travelMinutes,
            maxPacksPerDispatch,
            disrupted: false,
            disruptionReason: null,
            costPerPack,
        });
        links.push({
            linkId: `LNK-${b}-${a}`,
            fromStationId: b,
            toStationId: a,
            distanceKm: baseKm,
            travelTicks,
            travelMinutes,
            maxPacksPerDispatch,
            disrupted: false,
            disruptionReason: null,
            costPerPack,
        });
    }
    // 3. Allocate 320 simulated batteries across the 20 stations (~16 packs/station, more at hubs)
    const batteries = [];
    const stationWeights = STATION_SPECS.map((s) => s.id === 'STN-01' ? 1.45 : s.id === 'STN-02' ? 0.92 : s.demandScale);
    const weightSum = stationWeights.reduce((a, b) => a + b, 0);
    const rawCounts = stationWeights.map((w) => Math.max(11, Math.round((w / weightSum) * TOTAL_BATTERIES)));
    let diff = TOTAL_BATTERIES - rawCounts.reduce((a, b) => a + b, 0);
    let cursor = 0;
    while (diff !== 0) {
        if (diff > 0) {
            rawCounts[cursor % rawCounts.length] += 1;
            diff -= 1;
        }
        else if (rawCounts[cursor % rawCounts.length] > 10) {
            rawCounts[cursor % rawCounts.length] -= 1;
            diff += 1;
        }
        cursor += 1;
    }
    let batteryCounter = 1;
    const classes = ['PACK-L2-48V', 'PACK-L3-72V', 'PACK-STD-60V'];
    for (let sIdx = 0; sIdx < stations.length; sIdx++) {
        const station = stations[sIdx];
        const spec = STATION_SPECS[sIdx];
        const count = rawCounts[sIdx];
        let chargingAssigned = 0;
        const maxInitialCharging = Math.max(1, station.chargerSlots.length - 1);
        for (let i = 0; i < count; i++) {
            const batteryId = `BAT-${String(batteryCounter).padStart(4, '0')}`;
            batteryCounter += 1;
            const compClass = rng.weightedPick(classes, [
                spec.classMix['PACK-L2-48V'],
                spec.classMix['PACK-L3-72V'],
                spec.classMix['PACK-STD-60V'],
            ]);
            const chemistry = compClass === 'PACK-L3-72V' && rng.next() < 0.65 ? 'NMC-HighRate' : 'LFP-Standard';
            const maxChargeKw = compClass === 'PACK-L2-48V'
                ? chemistry === 'NMC-HighRate'
                    ? 4.8
                    : 3.6
                : compClass === 'PACK-STD-60V'
                    ? 5.4
                    : chemistry === 'NMC-HighRate'
                        ? 8.2
                        : 6.4;
            const nominalV = compClass === 'PACK-L2-48V' ? 48 : compClass === 'PACK-STD-60V' ? 60 : 72;
            const cycleCount = rng.int(45, 780);
            const sohEstimate = Number(Math.max(74, Math.min(99.5, 100 - cycleCount * 0.022 + rng.normal(0, 1.1))).toFixed(1));
            // Assign realistic state distribution; Station A has strong surplus, Station B starts leaner
            let state;
            const roll = rng.next();
            if (station.stationId === 'STN-01' && i < 13) {
                state = 'available';
            }
            else if (station.stationId === 'STN-02' && roll < 0.36) {
                state = 'available';
            }
            else if (roll < 0.64) {
                state = 'available';
            }
            else if (roll < 0.84 && chargingAssigned < maxInitialCharging) {
                state = 'charging';
                chargingAssigned += 1;
            }
            else if (roll < 0.96) {
                state = 'depleted';
            }
            else if (batteryCounter % 53 === 0) {
                state = 'inspection_hold';
            }
            else {
                state = 'depleted';
            }
            let soc = state === 'available'
                ? rng.int(92, 100)
                : state === 'charging'
                    ? rng.int(34, 84)
                    : state === 'depleted'
                        ? rng.int(12, 32)
                        : rng.int(18, 65);
            let tempC = state === 'charging'
                ? Number(rng.range(31, 39).toFixed(1))
                : Number(rng.range(24, 32).toFixed(1));
            let voltageV = Number((nominalV * (0.89 + (soc / 100) * 0.16)).toFixed(2));
            let irMohm = Number((18 + (100 - sohEstimate) * 0.65 + rng.range(-1.2, 1.8)).toFixed(1));
            const anomalyFlags = [];
            let inspectionNote = null;
            // Seed 6 realistic anomaly cases across the fleet for Battery Intelligence review
            if (batteryCounter === 28 || batteryCounter === 114 || batteryCounter === 241) {
                tempC = 44.8;
                anomalyFlags.push({
                    code: 'THERMAL_DRIFT',
                    severity: 'review_required',
                    evidence: `Cell pack temp ${tempC}°C is +3.4σ above class peer baseline (${(31.2).toFixed(1)}°C) during rest/charge cycle.`,
                    zScore: 3.4,
                    disclaimer: 'Indicator for qualified human review — NOT a BMS safety certification or diagnostic clearance.',
                    detectedAtTick: -2,
                });
                if (state !== 'available') {
                    state = 'inspection_hold';
                    inspectionNote = 'Flagged for thermal drift inspection before next swap dispatch.';
                }
            }
            else if (batteryCounter === 73 || batteryCounter === 189 || batteryCounter === 295) {
                voltageV = Number((nominalV * 0.84).toFixed(2));
                irMohm += 14.5;
                anomalyFlags.push({
                    code: 'VOLTAGE_SAG',
                    severity: batteryCounter === 189 ? 'review_required' : 'watch',
                    evidence: `Terminal voltage ${voltageV}V and impedance ${irMohm}mΩ deviate (+2.8σ) from expected ${compClass} SoC curve.`,
                    zScore: 2.8,
                    disclaimer: 'Indicator for qualified human review — NOT a BMS safety certification or diagnostic clearance.',
                    detectedAtTick: -1,
                });
            }
            let chargerSlotId = null;
            if (state === 'charging') {
                const freeSlot = station.chargerSlots.find((sl) => sl.operational && !sl.occupiedBatteryId);
                if (freeSlot) {
                    freeSlot.occupiedBatteryId = batteryId;
                    freeSlot.allocatedPowerKw = Math.min(freeSlot.maxPowerKw, maxChargeKw);
                    chargerSlotId = freeSlot.slotId;
                }
                else {
                    state = 'depleted';
                    soc = rng.int(15, 34);
                }
            }
            const history = [
                {
                    eventId: `EVT-INIT-${batteryId}-1`,
                    tick: -8,
                    timestampIso: tickToTimestampIso(-8),
                    batteryId,
                    eventType: 'swap_return',
                    fromStationId: station.stationId,
                    toStationId: station.stationId,
                    fromState: 'available',
                    toState: 'depleted',
                    socAfter: 21,
                    note: 'Returned depleted after urban fleet shift (synthetic initial history)',
                    actor: 'synthetic_seed',
                    isSimulated: true,
                },
                {
                    eventId: `EVT-INIT-${batteryId}-2`,
                    tick: -2,
                    timestampIso: tickToTimestampIso(-2),
                    batteryId,
                    eventType: state === 'available'
                        ? 'charge_complete'
                        : state === 'charging'
                            ? 'charge_start'
                            : state === 'inspection_hold'
                                ? 'inspection_flagged'
                                : 'swap_return',
                    fromStationId: station.stationId,
                    toStationId: station.stationId,
                    fromState: 'depleted',
                    toState: state,
                    socAfter: soc,
                    note: state === 'inspection_hold'
                        ? 'Placed on review hold due to thermal telemetry outlier'
                        : `Initialised in ${state} state (${soc}% SoC)`,
                    actor: 'synthetic_seed',
                    isSimulated: true,
                },
            ];
            batteries.push({
                batteryId,
                compatibilityClass: compClass,
                chemistry,
                stationId: station.stationId,
                activeTransferId: null,
                state,
                soc,
                sohEstimate,
                sohMethod: 'Coulomb-Cycle + Impedance Drift Estimator (Simulated)',
                temperatureC: tempC,
                voltageV,
                internalResistanceMohm: irMohm,
                maxChargeKw,
                thermalLimitC: chemistry === 'NMC-HighRate' ? 43.0 : 46.0,
                cycleCount,
                reservedByRequestId: null,
                reservedUntilTick: null,
                chargerSlotId,
                chargePriorityScore: 0,
                anomalyFlags,
                inspectionNote,
                isSimulatedTelemetry: true,
                eventHistory: history,
            });
        }
    }
    reconcileStationInventories(stations, batteries);
    return { stations, links, batteries };
}
