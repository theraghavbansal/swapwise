import type {
  BenchmarkExperimentReport,
  CompatibilityClass,
  ForecastEvaluationMetrics,
  NetworkStatePayload,
  OptimizationWeights,
  ScenarioTriggerRequest,
  ScenarioType,
  SwapAssuranceQuery,
  SwapAssuranceResponse,
  UserRole,
} from '../shared/types.js';

let currentRole: UserRole = 'network_ops_manager';

export function setApiRole(role: UserRole): void {
  currentRole = role;
}

export function getApiRole(): UserRole {
  return currentRole;
}

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'x-swapwise-role': currentRole,
      ...(options?.headers ?? {}),
    },
  });
  const body = (await res.json()) as T & { ok?: boolean; message?: string };
  if (!res.ok) {
    throw new Error(body.message || `API request failed (${res.status})`);
  }
  return body;
}

export const api = {
  getState: () => requestJson<NetworkStatePayload>('/api/state'),

  stepSimulation: (steps = 1) =>
    requestJson<{ ok: boolean; state: NetworkStatePayload }>('/api/simulation/step', {
      method: 'POST',
      body: JSON.stringify({ steps }),
    }),

  resetSimulation: (seed = 2027) =>
    requestJson<{ ok: boolean; state: NetworkStatePayload }>('/api/simulation/reset', {
      method: 'POST',
      body: JSON.stringify({ seed }),
    }),

  restoreSnapshot: (tick: number) =>
    requestJson<{ ok: boolean; state: NetworkStatePayload }>('/api/simulation/restore', {
      method: 'POST',
      body: JSON.stringify({ tick }),
    }),

  triggerScenario: (payload: ScenarioTriggerRequest) =>
    requestJson<{ ok: boolean; message: string; state: NetworkStatePayload }>(
      '/api/simulation/scenario',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  updateWeights: (weights: OptimizationWeights) =>
    requestJson<{ ok: boolean; state: NetworkStatePayload }>('/api/weights', {
      method: 'POST',
      body: JSON.stringify(weights),
    }),

  decideRecommendation: (
    recommendationId: string,
    decision: 'approve' | 'modify' | 'reject',
    modifiedQuantity?: number,
    note?: string,
  ) =>
    requestJson<{ ok: boolean; message: string; state: NetworkStatePayload }>(
      `/api/recommendations/${recommendationId}/decide`,
      {
        method: 'POST',
        body: JSON.stringify({ decision, modifiedQuantity, note }),
      },
    ),

  applyChargingSchedule: (stationId: string) =>
    requestJson<{ ok: boolean; message: string; state: NetworkStatePayload }>(
      `/api/charging/${stationId}/apply`,
      {
        method: 'POST',
      },
    ),

  toggleBatteryInspection: (
    batteryId: string,
    action: 'place_hold' | 'clear_hold',
    note: string,
  ) =>
    requestJson<{ ok: boolean; message: string; state: NetworkStatePayload }>(
      `/api/batteries/${batteryId}/inspection`,
      {
        method: 'POST',
        body: JSON.stringify({ action, note }),
      },
    ),

  querySwapAssurance: (query: SwapAssuranceQuery) =>
    requestJson<{ ok: boolean; assurance: SwapAssuranceResponse }>('/api/swap-assurance/query', {
      method: 'POST',
      body: JSON.stringify(query),
    }),

  reserveSwap: (stationId: string, compatibilityClass: CompatibilityClass, etaMinutes: number) =>
    requestJson<{ ok: boolean; message: string; state: NetworkStatePayload }>(
      '/api/swap-assurance/reserve',
      {
        method: 'POST',
        body: JSON.stringify({ stationId, compatibilityClass, etaMinutes }),
      },
    ),

  evaluateForecast: (stationId: string, regime: 'all' | 'calm' | 'peak' | 'surge') =>
    requestJson<{ ok: boolean; evaluation: ForecastEvaluationMetrics }>(
      `/api/forecast/evaluate?stationId=${encodeURIComponent(stationId)}&regime=${encodeURIComponent(regime)}`,
    ),

  runBenchmarkExperiment: (scenarioType: ScenarioType, seeds: number[], horizonTicks: number) =>
    requestJson<{ ok: boolean; report: BenchmarkExperimentReport }>('/api/experiments/run', {
      method: 'POST',
      body: JSON.stringify({ scenarioType, seeds, horizonTicks }),
    }),
};
