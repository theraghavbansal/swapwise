export type CompatibilityClass = 'PACK-L2-48V' | 'PACK-L3-72V' | 'PACK-STD-60V';

export type BatteryChemistry = 'LFP-Standard' | 'NMC-HighRate';

export type BatteryState =
  | 'available'
  | 'reserved'
  | 'charging'
  | 'depleted'
  | 'in_transit'
  | 'inspection_hold'
  | 'unavailable';

export type StationOperatingStatus = 'open' | 'restricted' | 'closed' | 'disrupted';

export type DemandZone =
  | 'commercial'
  | 'residential'
  | 'industrial'
  | 'market'
  | 'transport_hub';

export type UserRole =
  | 'network_ops_manager'
  | 'station_operator'
  | 'maintenance_engineer'
  | 'ev_driver'
  | 'executive_admin';

export type StrategyId = 'baseline_a' | 'baseline_b' | 'baseline_c' | 'swapwise';

export type ScenarioType =
  | 'station_b_45m_story'
  | 'demand_surge'
  | 'charger_failure'
  | 'battery_removal'
  | 'station_closure'
  | 'transport_disruption'
  | 'demand_shift';

export type RecommendationStatus =
  | 'pending_approval'
  | 'approved'
  | 'modified'
  | 'executing'
  | 'completed'
  | 'rejected'
  | 'failed'
  | 'verified';

export interface BatteryEventRecord {
  eventId: string;
  tick: number;
  timestampIso: string;
  batteryId: string;
  eventType:
    | 'swap_out'
    | 'swap_return'
    | 'charge_start'
    | 'charge_progress'
    | 'charge_complete'
    | 'reserved'
    | 'reservation_released'
    | 'transfer_dispatch'
    | 'transfer_arrival'
    | 'transfer_failed'
    | 'inspection_flagged'
    | 'inspection_cleared'
    | 'marked_unavailable';
  fromStationId: string | null;
  toStationId: string | null;
  fromState: BatteryState;
  toState: BatteryState;
  socAfter: number;
  note: string;
  actor: string;
  isSimulated: true;
}

export interface AnomalyIndicator {
  code: 'THERMAL_DRIFT' | 'VOLTAGE_SAG' | 'SOH_DECAY_OUTLIER' | 'CHARGE_TAPER_STALL';
  severity: 'watch' | 'review_required';
  evidence: string;
  zScore: number;
  /** Governance safety guard: SWAPWISE never certifies safety or overrides BMS */
  disclaimer: 'Indicator for qualified human review — NOT a BMS safety certification or diagnostic clearance.';
  detectedAtTick: number;
}

export interface BatteryPack {
  batteryId: string;
  compatibilityClass: CompatibilityClass;
  chemistry: BatteryChemistry;
  stationId: string | null;
  activeTransferId: string | null;
  state: BatteryState;
  soc: number;
  sohEstimate: number;
  sohMethod: string;
  temperatureC: number;
  voltageV: number;
  internalResistanceMohm: number;
  maxChargeKw: number;
  thermalLimitC: number;
  cycleCount: number;
  reservedByRequestId: string | null;
  reservedUntilTick: number | null;
  chargerSlotId: string | null;
  chargePriorityScore: number;
  anomalyFlags: AnomalyIndicator[];
  inspectionNote: string | null;
  isSimulatedTelemetry: true;
  eventHistory: BatteryEventRecord[];
}

export interface ChargerSlot {
  slotId: string;
  stationId: string;
  maxPowerKw: number;
  operational: boolean;
  occupiedBatteryId: string | null;
  allocatedPowerKw: number;
  estimatedCompletionTick: number | null;
  faultReason: string | null;
}

export interface TransferLink {
  linkId: string;
  fromStationId: string;
  toStationId: string;
  distanceKm: number;
  travelTicks: number;
  travelMinutes: number;
  maxPacksPerDispatch: number;
  disrupted: boolean;
  disruptionReason: string | null;
  costPerPack: number;
}

export interface StationDemandInterval {
  tick: number;
  timestampIso: string;
  byClass: Record<CompatibilityClass, number>;
  totalRequests: number;
  fulfilledSwaps: number;
  stockouts: number;
  avgWaitMinutes: number;
}

export interface Station {
  stationId: string;
  code: string;
  name: string;
  zone: DemandZone;
  coordinates: { x: number; y: number; lat: number; lng: number };
  operatingStatus: StationOperatingStatus;
  supportedClasses: CompatibilityClass[];
  minReserveByClass: Record<CompatibilityClass, number>;
  chargerSlots: ChargerSlot[];
  feederCapKw: number;
  baseHourlyProfile: number[];
  classMix: Record<CompatibilityClass, number>;
  /** Calculated and reconciled against batteries array every tick */
  inventoryByState: Record<BatteryState, number>;
  inventoryByClassAndState: Record<CompatibilityClass, Record<BatteryState, number>>;
  demandHistory: StationDemandInterval[];
  serviceMetrics: {
    totalRequests: number;
    fulfilledSwaps: number;
    stockouts: number;
    totalWaitMinutes: number;
    avgWaitMinutes: number;
    chargerUtilizationPct: number;
  };
  activeFaults: string[];
}

export interface ActiveTransfer {
  transferId: string;
  recommendationId: string | null;
  fromStationId: string;
  toStationId: string;
  linkId: string;
  compatibilityClass: CompatibilityClass;
  batteryIds: string[];
  departedTick: number;
  etaTick: number;
  status: 'in_transit' | 'completed' | 'failed';
  distanceKm: number;
  estimatedCost: number;
  reason: string;
}

export interface ReservationRecord {
  reservationId: string;
  stationId: string;
  batteryId: string;
  compatibilityClass: CompatibilityClass;
  driverTag: string;
  createdTick: number;
  arrivalEtaTick: number;
  expiresTick: number;
  status: 'active' | 'fulfilled' | 'expired' | 'cancelled';
}

export interface ForecastBucket {
  tick: number;
  timestampIso: string;
  minutesAhead: number;
  naiveMa: number;
  seasonalProfile: number;
  swapwiseP10: number;
  swapwiseP50: number;
  swapwiseP90: number;
  surgeDetected: boolean;
  actual?: number;
}

export interface ForecastEvaluationMetrics {
  stationId: string;
  regime: 'all' | 'calm' | 'peak' | 'surge';
  holdoutCount: number;
  models: {
    naiveMa: { mae: number; rmse: number; smape: number };
    seasonal: { mae: number; rmse: number; smape: number };
    swapwise: { mae: number; rmse: number; smape: number; interval80CoveragePct: number };
  };
}

export interface OptimizationWeights {
  alphaShortage: number;
  betaTransfer: number;
  gammaCharging: number;
  deltaDegradation: number;
}

export interface ConstraintCheckResult {
  constraintName:
    | 'compatibility_match'
    | 'serviceability_status'
    | 'source_reserve_floor'
    | 'route_and_transport_capacity'
    | 'charger_and_pack_limits'
    | 'inspection_hold_exclusion';
  passed: boolean;
  detail: string;
}

export interface CandidateIntervention {
  candidateId: string;
  kind: 'transfer' | 'charging_reprioritisation' | 'demand_redirect' | 'combined_recovery' | 'do_nothing';
  title: string;
  sourceStationId: string | null;
  targetStationId: string;
  compatibilityClass: CompatibilityClass;
  quantity: number;
  feasible: boolean;
  constraintChecks: ConstraintCheckResult[];
  rejectionReason: string | null;
  objectiveCostBreakdown: {
    shortageCost: number;
    transferCost: number;
    chargingCost: number;
    degradationCost: number;
    totalObjectiveCost: number;
  };
  projectedStockoutsAvoided: number;
  projectedSourceRemainingReserve: number | null;
  etaMinutes: number;
}

export interface RecommendationProvenance {
  inputTimestampIso: string;
  tickGenerated: number;
  modelVersion: string;
  ruleVersion: string;
  weightsSnapshot: OptimizationWeights;
  constraintsApplied: string[];
  confidenceScore: number;
  confidenceBand: 'high' | 'moderate' | 'low';
  approverRole: UserRole | null;
  approverNote: string | null;
  decidedAtTick: number | null;
}

export interface ClosedLoopRecommendation {
  recommendationId: string;
  incidentId: string;
  stationId: string;
  compatibilityClass: CompatibilityClass;
  stage: 'detect' | 'predict' | 'optimise' | 'approve' | 'execute' | 'verify' | 'learn';
  status: RecommendationStatus;
  severity: 'critical' | 'high' | 'medium' | 'low';
  horizonMinutes: number;
  riskSummary: string;
  contributingFactors: string[];
  predictedShortagePacks: number;
  recommendedAction: CandidateIntervention;
  rejectedAlternatives: CandidateIntervention[];
  allCandidates: CandidateIntervention[];
  provenance: RecommendationProvenance;
  linkedTransferId: string | null;
  executionOutcome: {
    verifiedAtTick: number | null;
    predictedPostServiceable: number;
    actualPostServiceable: number | null;
    predictedStockoutsAfter: number;
    actualStockoutsAfter: number | null;
    outcomeDeviation: number | null;
    verdict: 'pending' | 'outperformed' | 'on_target' | 'underperformed' | 'rejected_by_operator';
    learningNote: string | null;
  };
}

export interface IncidentRecord {
  incidentId: string;
  stationId: string;
  compatibilityClass: CompatibilityClass;
  title: string;
  severity: 'critical' | 'high' | 'medium';
  status: 'open' | 'mitigating' | 'resolved' | 'unmitigated';
  detectedTick: number;
  horizonMinutes: number;
  ownerRole: UserRole;
  factors: string[];
  predictedImpactPacks: number;
  recommendationId: string | null;
  timeline: Array<{
    tick: number;
    timestampIso: string;
    message: string;
    actor: string;
  }>;
}

export interface ChargingPrioritySlotPlan {
  slotId: string;
  batteryId: string | null;
  compatibilityClass: CompatibilityClass | null;
  currentSoc: number;
  sohEstimate: number;
  temperatureC: number;
  baselineOrder: number;
  swapwisePriorityOrder: number;
  allocatedKw: number;
  packMaxKw: number;
  thermalDerated: boolean;
  estimatedMinutesTo90: number;
  rationale: string;
}

export interface StationChargingPlan {
  stationId: string;
  feederCapKw: number;
  allocatedTotalKw: number;
  activeSlotsCount: number;
  totalSlotsCount: number;
  baselineAvgMinutesToReady: number;
  swapwiseAvgMinutesToReady: number;
  urgentClassNeeded: CompatibilityClass | null;
  slots: ChargingPrioritySlotPlan[];
  constraintsVerified: string[];
}

export interface SwapAssuranceQuery {
  targetStationId: string;
  compatibilityClass: CompatibilityClass;
  etaMinutes: number;
  driverOriginStationId?: string;
}

export interface SwapAssuranceAlternative {
  stationId: string;
  stationName: string;
  zone: DemandZone;
  distanceKm: number;
  detourMinutes: number;
  adjustedEtaMinutes: number;
  currentServiceable: number;
  projectedServiceableP50: number;
  swapProbability: number;
  confidenceBand: 'high' | 'moderate' | 'low';
  expectedWaitMinutes: number;
}

export interface SwapAssuranceResponse {
  query: SwapAssuranceQuery;
  stationName: string;
  stationStatus: StationOperatingStatus;
  currentServiceableCount: number;
  projectedAtArrival: {
    etaTick: number;
    expectedChargeCompletions: number;
    expectedTransferArrivals: number;
    existingReservations: number;
    expectedIncomingDemandMean: number;
    expectedIncomingDemandStd: number;
    projectedServiceableP10: number;
    projectedServiceableP50: number;
    projectedServiceableP90: number;
  };
  swapProbability: number;
  availabilityCategory: 'High Confidence' | 'Moderate Confidence' | 'At Risk / Low';
  experimentalLabel: 'Simulated Arrival-Time Estimate (Experimental — Not a Fulfilment Guarantee)';
  expectedWaitMinutes: number;
  calibrationBrierScore: number;
  reservationState: 'forecast_only' | 'reserved_confirmed';
  explanation: string[];
  alternatives: SwapAssuranceAlternative[];
}

export interface SystemAuditEntry {
  auditId: string;
  tick: number;
  timestampIso: string;
  category: 'simulation' | 'scenario' | 'recommendation' | 'approval' | 'execution' | 'verification' | 'safety' | 'integrity';
  actorRole: UserRole | 'system_engine';
  stationId: string | null;
  summary: string;
  details: string;
  provenanceRef?: string;
}

export interface IntegrityCheckReport {
  tick: number;
  passed: boolean;
  totalBatteriesExpected: number;
  totalBatteriesObserved: number;
  duplicateBatteryIds: string[];
  doubleCountedStations: string[];
  reconciliationErrors: string[];
  chargerLimitViolations: string[];
  checkedAtIso: string;
}

export interface NetworkOverviewMetrics {
  totalStations: number;
  openStations: number;
  restrictedOrDisruptedStations: number;
  totalBatteries: number;
  stateTotals: Record<BatteryState, number>;
  overallSwapRatePct: number;
  stockoutRatePct: number;
  avgWaitMinutes: number;
  chargerUtilizationPct: number;
  batteryUtilizationPct: number;
  totalTransferDistanceKm: number;
  activeTransfersCount: number;
  activeIncidentsCount: number;
  pendingApprovalsCount: number;
  recommendationFeasibilityPct: number;
  executionSuccessRatePct: number;
  meanOutcomeDeviation: number;
  forecastMeanMae: number;
}

export interface ScenarioTriggerRequest {
  scenarioType: ScenarioType;
  targetStationId?: string;
  secondaryStationId?: string;
  targetLinkId?: string;
  severity?: 'moderate' | 'severe';
  note?: string;
}

export interface CounterfactualComparison {
  scenarioLabel: string;
  horizonTicks: number;
  doNothing: {
    stockoutRatePct: number;
    totalStockouts: number;
    avgWaitMinutes: number;
    affectedStations: number;
  };
  withSwapwise: {
    stockoutRatePct: number;
    totalStockouts: number;
    avgWaitMinutes: number;
    transfersExecuted: number;
    transferDistanceKm: number;
    stockoutsPrevented: number;
  };
}

export interface StrategyBenchmarkRow {
  strategy: StrategyId;
  label: string;
  description: string;
  seedsCount: number;
  metrics: {
    stockoutRatePct: { mean: number; std: number };
    successfulSwapRatePct: { mean: number; std: number };
    avgWaitMinutes: { mean: number; std: number };
    transferDistanceKm: { mean: number; std: number };
    transferCostUnits: { mean: number; std: number };
    chargingUtilizationPct: { mean: number; std: number };
    batteryUtilizationPct: { mean: number; std: number };
    forecastMae: { mean: number; std: number };
    recommendationFeasibilityPct: { mean: number; std: number };
    executionRatePct: { mean: number; std: number };
    outcomeDeviation: { mean: number; std: number };
  };
}

export interface SensitivityPoint {
  parameterValue: number;
  parameterLabel: string;
  baselineAStockoutPct: number;
  swapwiseStockoutPct: number;
  swapwiseTransferKm: number;
}

export interface BenchmarkExperimentReport {
  runId: string;
  scenarioType: ScenarioType;
  seeds: number[];
  horizonTicks: number;
  generatedAtIso: string;
  strategies: StrategyBenchmarkRow[];
  sensitivity: {
    demandMultiplier: SensitivityPoint[];
    reserveFloor: SensitivityPoint[];
    transferCostMultiplier: SensitivityPoint[];
  };
  limitationsAndFailureCases: string[];
  assumptionsUsed: Record<string, string | number | boolean>;
}

export interface TwinSnapshotSummary {
  tick: number;
  timestampIso: string;
  stockoutRatePct: number;
  serviceablePacks: number;
  activeIncidents: number;
  activeTransfers: number;
}

export interface NetworkStatePayload {
  meta: {
    environmentLabel: 'SYNTHETIC DIGITAL TWIN · NOT LIVE OPERATOR DATA';
    seed: number;
    tick: number;
    tickMinutes: number;
    timestampIso: string;
    dayIndex: number;
    timeOfDayLabel: string;
    modelVersion: string;
    activeScenarioLabel: string | null;
    weights: OptimizationWeights;
  };
  overview: NetworkOverviewMetrics;
  integrity: IntegrityCheckReport;
  stations: Station[];
  links: TransferLink[];
  batteries: BatteryPack[];
  activeTransfers: ActiveTransfer[];
  reservations: ReservationRecord[];
  incidents: IncidentRecord[];
  recommendations: ClosedLoopRecommendation[];
  chargingPlans: Record<string, StationChargingPlan>;
  forecastsByStation: Record<string, ForecastBucket[]>;
  forecastEvalByStation: ForecastEvaluationMetrics[];
  auditLog: SystemAuditEntry[];
  historyTimeline: TwinSnapshotSummary[];
  counterfactual: CounterfactualComparison | null;
}
