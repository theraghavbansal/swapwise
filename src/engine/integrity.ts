import type {
  ActiveTransfer,
  BatteryPack,
  BatteryState,
  CompatibilityClass,
  IntegrityCheckReport,
  Station,
} from '../shared/types.js';

const ALL_STATES: BatteryState[] = [
  'available',
  'reserved',
  'charging',
  'depleted',
  'in_transit',
  'inspection_hold',
  'unavailable',
];

const ALL_CLASSES: CompatibilityClass[] = ['PACK-L2-48V', 'PACK-L3-72V', 'PACK-STD-60V'];

export function emptyStateRecord(): Record<BatteryState, number> {
  return {
    available: 0,
    reserved: 0,
    charging: 0,
    depleted: 0,
    in_transit: 0,
    inspection_hold: 0,
    unavailable: 0,
  };
}

/**
 * Recomputes every station's inventoryByState and inventoryByClassAndState
 * strictly from the single-source-of-truth batteries array so station counts
 * can never drift out of sync.
 */
export function reconcileStationInventories(stations: Station[], batteries: BatteryPack[]): void {
  const stationMap = new Map<string, Station>();
  for (const s of stations) {
    s.inventoryByState = emptyStateRecord();
    s.inventoryByClassAndState = {
      'PACK-L2-48V': emptyStateRecord(),
      'PACK-L3-72V': emptyStateRecord(),
      'PACK-STD-60V': emptyStateRecord(),
    };
    stationMap.set(s.stationId, s);
  }

  for (const b of batteries) {
    if (b.state === 'in_transit' || !b.stationId) {
      continue;
    }
    const st = stationMap.get(b.stationId);
    if (st) {
      st.inventoryByState[b.state] += 1;
      st.inventoryByClassAndState[b.compatibilityClass][b.state] += 1;
    }
  }
}

/**
 * Verifies all Section 9.4 Data Integrity Rules:
 * - Conservation of total battery inventory (expected count == observed count)
 * - Every battery has one unique ID, one mutually exclusive state, and either one stationId or activeTransferId
 * - Station inventory counts reconcile cleanly with battery list
 * - Active charger allocations never exceed slot maxPowerKw or station feederCapKw
 */
export function verifyNetworkIntegrity(
  tick: number,
  timestampIso: string,
  expectedTotalBatteries: number,
  stations: Station[],
  batteries: BatteryPack[],
  activeTransfers: ActiveTransfer[],
): IntegrityCheckReport {
  const seenIds = new Set<string>();
  const duplicateBatteryIds: string[] = [];
  const doubleCountedStations: string[] = [];
  const reconciliationErrors: string[] = [];
  const chargerLimitViolations: string[] = [];

  const activeTransferSet = new Set(
    activeTransfers.filter((t) => t.status === 'in_transit').map((t) => t.transferId),
  );
  const batteryById = new Map<string, BatteryPack>();

  for (const b of batteries) {
    if (seenIds.has(b.batteryId)) {
      duplicateBatteryIds.push(b.batteryId);
    }
    seenIds.add(b.batteryId);
    batteryById.set(b.batteryId, b);

    if (b.state === 'in_transit') {
      if (b.stationId !== null || !b.activeTransferId || !activeTransferSet.has(b.activeTransferId)) {
        reconciliationErrors.push(
          `${b.batteryId} is in_transit but has stationId=${b.stationId} / transferId=${b.activeTransferId}`,
        );
      }
    } else if (!b.stationId) {
      reconciliationErrors.push(`${b.batteryId} in state ${b.state} has null stationId`);
    }

    if ((b.state === 'inspection_hold' || b.state === 'unavailable') && b.reservedByRequestId !== null) {
      reconciliationErrors.push(`${b.batteryId} cannot hold reservation while ${b.state}`);
    }
  }

  // Verify transfer battery memberships have no duplicates across active transfers
  const seenInTransfers = new Set<string>();
  for (const tr of activeTransfers) {
    if (tr.status !== 'in_transit') continue;
    for (const bid of tr.batteryIds) {
      if (seenInTransfers.has(bid)) {
        doubleCountedStations.push(`Battery ${bid} assigned to multiple active transfers`);
      }
      seenInTransfers.add(bid);
      const pack = batteryById.get(bid);
      if (!pack || pack.state !== 'in_transit') {
        reconciliationErrors.push(`Transfer ${tr.transferId} references ${bid} whose state is ${pack?.state}`);
      }
    }
  }

  // Verify station state sums & charger limits
  let stationAssignedCount = 0;
  for (const st of stations) {
    const sumStates = ALL_STATES.reduce((acc, s) => acc + st.inventoryByState[s], 0);
    stationAssignedCount += sumStates;

    let classSum = 0;
    for (const c of ALL_CLASSES) {
      for (const s of ALL_STATES) {
        classSum += st.inventoryByClassAndState[c][s];
      }
    }
    if (sumStates !== classSum) {
      reconciliationErrors.push(
        `Station ${st.stationId} state sum (${sumStates}) != class-state sum (${classSum})`,
      );
    }

    let stationAllocatedKw = 0;
    for (const slot of st.chargerSlots) {
      if (slot.allocatedPowerKw > slot.maxPowerKw + 1e-6) {
        chargerLimitViolations.push(
          `Slot ${slot.slotId} allocated ${slot.allocatedPowerKw.toFixed(1)}kW > max ${slot.maxPowerKw}kW`,
        );
      }
      if (slot.occupiedBatteryId) {
        const pack = batteryById.get(slot.occupiedBatteryId);
        if (!pack || pack.stationId !== st.stationId || pack.state !== 'charging') {
          reconciliationErrors.push(
            `Slot ${slot.slotId} holds ${slot.occupiedBatteryId} in invalid state ${pack?.state}`,
          );
        } else if (slot.allocatedPowerKw > pack.maxChargeKw + 1e-6) {
          chargerLimitViolations.push(
            `Slot ${slot.slotId} pushes ${slot.allocatedPowerKw.toFixed(1)}kW > pack ${pack.batteryId} cap ${pack.maxChargeKw}kW`,
          );
        }
      }
      stationAllocatedKw += slot.allocatedPowerKw;
    }
    if (stationAllocatedKw > st.feederCapKw + 1e-6) {
      chargerLimitViolations.push(
        `Station ${st.stationId} total allocated ${stationAllocatedKw.toFixed(1)}kW > feeder cap ${st.feederCapKw}kW`,
      );
    }
  }

  const totalAccounted = stationAssignedCount + seenInTransfers.size;
  if (totalAccounted !== expectedTotalBatteries) {
    reconciliationErrors.push(
      `Inventory conservation mismatch: station-assigned (${stationAssignedCount}) + in-transit (${seenInTransfers.size}) = ${totalAccounted} != ${expectedTotalBatteries}`,
    );
  }

  const passed =
    batteries.length === expectedTotalBatteries &&
    duplicateBatteryIds.length === 0 &&
    doubleCountedStations.length === 0 &&
    reconciliationErrors.length === 0 &&
    chargerLimitViolations.length === 0;

  return {
    tick,
    passed,
    totalBatteriesExpected: expectedTotalBatteries,
    totalBatteriesObserved: batteries.length,
    duplicateBatteryIds,
    doubleCountedStations,
    reconciliationErrors,
    chargerLimitViolations,
    checkedAtIso: timestampIso,
  };
}
