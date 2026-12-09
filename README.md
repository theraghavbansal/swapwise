# SWAPWISE — The Intelligence Layer for Battery-Swapping Networks

> **Intelligence Behind Every Swap.**  
> A predictive, health-aware, and constraint-based operational decision-support platform for multi-station EV battery-swapping networks.

> [!NOTE]
> **Synthetic Prototype & Claims Discipline:** SWAPWISE runs on a documented **20-station, 320-battery synthetic digital twin** (`Seed #2027`, 15-minute simulation ticks). It is **not** connected to Battery Smart's live production systems, does **not** claim access to private operator telemetry, and does **not** override Battery Management System (BMS) safety interlocks. All reported metrics reflect controlled simulated outcomes.

---

## Table of Contents

- [1. The Operational Problem](#1-the-operational-problem)
- [2. Signature Capabilities](#2-signature-capabilities)
- [3. System Architecture](#3-system-architecture)
- [4. Mathematical & Algorithmic Core](#4-mathematical--algorithmic-core)
- [5. Synthetic Digital Twin & Data Integrity Rules](#5-synthetic-digital-twin--data-integrity-rules)
- [6. Enterprise Interface (12 Screens)](#6-enterprise-interface-12-screens)
- [7. Scenario Sandbox & Reproducible Benchmarks](#7-scenario-sandbox--reproducible-benchmarks)
- [8. REST API & RBAC Governance](#8-rest-api--rbac-governance)
- [9. Getting Started & Verification](#9-getting-started--verification)
- [10. Guided 2-Minute Demo Walkthrough](#10-guided-2-minute-demo-walkthrough)
- [11. Safety Boundaries & Honest Limitations](#11-safety-boundaries--honest-limitations)
- [12. Project Structure](#12-project-structure)

---

## 1. The Operational Problem

Counting batteries on a static dashboard does not reflect swap readiness. At any station, physical inventory hides operational constraints:

| Why Basic Dashboards Mislead | Operational Reality Solved by SWAPWISE |
| :--- | :--- |
| **Present ≠ Ready** | Batteries may be `depleted`, `charging`, `reserved`, `inspection_hold`, or `unavailable`. Only healthy, compatible `available` packs (≥ 90% SoC) can fulfil an immediate swap. |
| **Compatibility Silos** | Packs differ across vehicle platforms (`PACK-L2-48V` 2W delivery, `PACK-L3-72V` 3W cargo, `PACK-STD-60V` commuter). Stock cannot be treated as universally interchangeable. |
| **Cascading Station Risk** | Pulling packs from Station A to rescue Station B without respecting Station A's safety floor simply shifts the stockout upstream. |
| **Charger & Thermal Limits** | Stations share feeder power caps (`feederCapKw`), slot capacities, and pack-specific thermal/C-rate limits. |
| **Arrival-Time Uncertainty** | Drivers care whether a compatible battery will be ready **when they arrive** (e.g., 30–45 minutes later), not what sits on the rack right now. |

---

## 2. Signature Capabilities

### 1. Swap Assurance Engine (`src/engine/swapAssurance.ts`)
Estimates the probability that a **compatible, serviceable** battery will be ready at a driver's expected arrival time—explicitly distinguishing probabilistic **Forecast Estimates** from **Confirmed Reservations**:
- Projects net station inventory over `[t_now, t_arrival]`:
  - **+** Current `available` inventory matching the driver's `compatibilityClass`
  - **+** Scheduled `charging` completions reaching ≥ 90% SoC before arrival
  - **+** Active `in_transit` transfers arriving before arrival
  - **−** Existing `reserved` holds and forecasted competing arrival demand (modeled across `[P10, P50, P90]` uncertainty)
- Outputs **Swap Probability**, **Confidence Band** (`High Confidence ≥ 80%`, `Moderate Confidence 50–79%`, `At Risk / Low < 50%`), **Expected Wait Time**, **Brier Calibration Score**, live reservation locking (`available → reserved`), and **detour-adjusted Alternative Stations**.

### 2. Closed-Loop Network Orchestration (`src/engine/orchestrator.ts`)
Connects risk detection to human-governed intervention and empirical outcome verification:

```text
Detect ──▶ Predict ──▶ Optimise ──▶ Approve ──▶ Execute ──▶ Verify ──▶ Learn
```

1. **Detect:** Scans 60-minute rolling horizons across every `(station, compatibilityClass)` pair for surging demand, charger faults, or reserve deficits.
2. **Predict:** Quantifies expected shortfall, horizon window, and root-cause contributors.
3. **Optimise:** Evaluates transfers, smart charging reprioritisation, combined recovery, demand redirection, and a "do nothing" counterfactual against 6 hard constraints.
4. **Approve:** Presents explainable recommendations with full provenance (`modelVersion`, `ruleVersion`, confidence, rejected alternatives) for operator **Approve / Modify / Reject**.
5. **Execute:** Dispatches specific `batteryIds` into `in_transit` transfers or applies priority charging schedules.
6. **Verify & Learn:** Evaluates `actualPostServiceable` vs `predictedPostServiceable` (`outcomeDeviation`) once the horizon matures and logs learning feedback.

---

## 3. System Architecture

SWAPWISE strictly decouples **simulation**, **prediction**, **optimisation**, **governance**, and **UI** so algorithms can be tested deterministically without browser state:

```mermaid
flowchart LR
  Sim["Synthetic City & Twin Simulator<br/>(src/engine/simulator.ts)"] --> State["Single Source of Truth<br/>320 Packs · 20 Stations · Event Log"]
  State --> Integrity["Data Integrity Enforcer<br/>(src/engine/integrity.ts)"]
  State --> Pred["Prediction Services<br/>Forecast · Swap Assurance · Health"]
  Pred --> Opt["Constraint Optimisers<br/>Allocation Solver · Charging Scheduler"]
  Opt --> Orch["Closed-Loop Orchestrator<br/>Provenance · RBAC Approvals · Verify"]
  Orch --> API["Express REST API + RBAC<br/>(src/server/index.ts)"]
  API --> UI["12-Screen Enterprise UI<br/>(React 19 + Tailwind + Custom SVG)"]
```

---

## 4. Mathematical & Algorithmic Core

| Module | Method & Engineering Details | Source |
| :--- | :--- | :--- |
| **Demand Forecasting** | Compares `Rolling MA(4)`, `Diurnal Seasonal Profile`, and `SWAPWISE Contextual Forecaster` (Seasonal + EWMA residual adaptation + CUSUM regime-shift surge detector + empirical `P10–P90` prediction intervals). Evaluated strictly causally via walk-forward holdout (`MAE`, `RMSE`, `sMAPE`, `80% Coverage`) across `all`, `calm`, `peak`, and `surge` regimes. | [`src/engine/demandForecast.ts`](src/engine/demandForecast.ts) |
| **Allocation Optimiser** | Minimises interpretable objective `Z = α·Shortage + β·Transfer + γ·Charging + δ·Degradation` with live-tunable weights `(α, β, γ, δ)`. Audits every candidate against 6 hard constraints (`compatibility_match`, `serviceability_status`, `source_reserve_floor`, `route_and_transport_capacity`, `charger_and_pack_limits`, `inspection_hold_exclusion`) and returns exact rejection reasons for infeasible options. | [`src/engine/allocationSolver.ts`](src/engine/allocationSolver.ts) |
| **Charging Scheduler** | Prioritises depleted/charging packs by upcoming compatibility deficit, closeness to 90% SoC, feeder cap (`feederCapKw`), slot cap (`maxPowerKw`), pack limit (`maxChargeKw`), and automatic **55% thermal derating** when `temperatureC ≥ thermalLimitC - 2.0°C`. | [`src/engine/chargingScheduler.ts`](src/engine/chargingScheduler.ts) |
| **Battery Health Intelligence** | Computes peer-cohort Z-scores for `THERMAL_DRIFT`, `VOLTAGE_SAG`, and `SOH_DECAY_OUTLIER`. Every flag carries a mandatory disclaimer: *"Indicator for qualified human review — NOT a BMS safety certification or diagnostic clearance."* | [`src/engine/batteryHealth.ts`](src/engine/batteryHealth.ts) |
| **Arrival Swap Assurance** | Convolves Poisson/overdispersed arrival demand across forecast uncertainty bounds against projected `[current + completions + arrivals]` supply to calculate arrival survival probability and queue wait time. | [`src/engine/swapAssurance.ts`](src/engine/swapAssurance.ts) |

---

## 5. Synthetic Digital Twin & Data Integrity Rules

Built from deterministic Mulberry32 PRNG (`src/engine/rng.ts`) with 24 hours (96 historical 15-minute intervals) pre-seeded for leak-free evaluation:

- **20 Stations (`STN-01` – `STN-20`):** Distributed across 5 zones (`transport_hub`, `market`, `commercial`, `industrial`, `residential`) with bidirectional `TransferLink` corridors, distances, travel times, and dispatch capacities.
- **320 Simulated Batteries (`BAT-0001` – `BAT-0320`):** Across `PACK-L2-48V`, `PACK-L3-72V`, and `PACK-STD-60V`, and chemistries `LFP-Standard` and `NMC-HighRate`.
- **7 Mutually Exclusive States:** `available`, `reserved`, `charging`, `depleted`, `in_transit`, `inspection_hold`, `unavailable`.

### Enforced Invariants (`verifyNetworkIntegrity()`)
After every simulation tick, scenario injection, transfer dispatch, reservation, or inspection update, [`src/engine/integrity.ts`](src/engine/integrity.ts) asserts:
1. **Inventory Conservation:** Total accounted packs across stations + active transfers strictly equals `320`.
2. **Unique Location:** No battery appears in two stations or two transfers simultaneously (`stationId = null` strictly iff `state === 'in_transit'`).
3. **State Reconciliation:** Station `inventoryByState` and `inventoryByClassAndState` strictly match the single-source-of-truth battery registry.
4. **Charger & Thermal Limits:** Slot allocations never exceed slot `maxPowerKw`, pack `maxChargeKw`, or station `feederCapKw`.
5. **Safety Exclusion:** `inspection_hold` and `unavailable` packs cannot hold driver reservations or enter allocation pools.
6. **Immutable Audit Trail:** Every material state transition appends a timestamped `BatteryEventRecord` and `SystemAuditEntry`.

---

## 6. Enterprise Interface (12 Screens)

Built in React 19 + TypeScript + Tailwind CSS v4 + Lucide Icons + custom interactive SVG charts and topology maps (`#060B16` deep-navy base, `#38BDF8` electric-blue highlights, tabular monospace telemetry):

| Screen | Purpose & Interactive Features |
| :--- | :--- |
| **1. Overview** | Command cockpit with 6 KPI cards, priority shortage radar, 320-pack state conservation bar, active transfers, counterfactual comparison card, and one-click `Trigger 45m Station B Shortage` preset. |
| **2. Live Map** | Interactive 20-station SVG topology over 5 shaded zones with compatibility class filters, pulsing shortage halos, active/proposed/disrupted corridor overlays, and click-to-inspect station drawer. |
| **3. Stations** | Zone-filterable 20-station matrix, individual charger bay rack view (`kW`, `SoC%`, temp, `OFFLINE` faults), and station demand forecasts. |
| **4. Batteries** | Searchable 320-pack registry, Z-score anomaly review cards, chronological event ledger, and role-gated `Place / Clear Inspection Hold` workflow. |
| **5. Demand Intelligence** | Interactive `P10–P90` forecast ribbon chart with hover crosshair, CUSUM surge markers, regime filter (`all`/`calm`/`peak`/`surge`), and causal walk-forward error table. |
| **6. Charging Optimiser** | Feeder cap gauge, Baseline FIFO vs SWAPWISE time-to-ready comparison, thermal derating badges, and `Apply Priority Schedule` execution. |
| **7. Network Optimiser** | Live `(α, β, γ, δ)` weight sliders that re-solve recommendations in real time, 4-term cost breakdown, hard-constraint checks, and rejected alternatives matrix. |
| **8. Swap Assurance** | Driver destination/compatibility/ETA simulator contrasting Current vs Arrival-Time P50 stock, live `Confirm Simulated Swap Reservation`, and ranked detour-adjusted alternative stations. |
| **9. Incident Centre** | Full closed-loop incident dossier with `Approve`, `Modify Qty & Execute`, and `Reject` controls plus Predicted vs Actual outcome verification. |
| **10. Simulation Lab** | Inject all 6 disruption scenarios + Station B 45m story, step `+15m`/`+60m`, customize random seed, and scrub back via deterministic snapshot replay. |
| **11. Analytics** | Multi-seed benchmark runner comparing Baseline A, Baseline B, Baseline C, and SWAPWISE across 11 metrics, grouped SVG charts, 3 sensitivity sweeps, and published failure cases. |
| **12. Audit & Settings** | Interactive 5-role RBAC permission switcher, live 320/320 integrity verifier, safety disclaimers, and category-filterable audit & provenance ledger. |

---

## 7. Scenario Sandbox & Reproducible Benchmarks

### Supported Disruption Scenarios (`Simulation Lab`)
- **Signature Demo Preset (`station_b_45m_story`):** +135% demand surge + 2 charger unit failures at Station B (`STN-02`), creating a projected 45-minute shortfall resolvable via Station A (`STN-01`) transfer + smart charging.
- **Demand Surge (`demand_surge`):** Local arrival spike testing CUSUM detection and recovery.
- **Charger Failure (`charger_failure`):** Disables 2–3 charger bays and triggers feeder rerouting.
- **Battery Removal (`battery_removal`):** Quarantines packs into `inspection_hold` to test non-allocatable resilience.
- **Station Closure (`station_closure`):** Takes a station offline and shifts demand to neighbouring corridors.
- **Transport Disruption (`transport_disruption`):** Blocks a road link (`disrupted = true`) so the optimiser rejects blocked corridors and selects valid alternatives.
- **Demand Shift (`demand_shift`):** Migrates demand dynamically from one station/zone to another.

### Multi-Seed Benchmark Engine (`src/engine/experiments.ts`)
Evaluates four strategies under identical initial states, random seeds (e.g. `2027–2031`), and disruption sequences:
- **Baseline A:** Reactive local operations (no predictions, FIFO charging)
- **Baseline B:** Static threshold transfers (redistributes whenever current stock `< 2` without forecasts or reserve checks)
- **Baseline C:** Greedy highest-SoC local charging priority
- **SWAPWISE:** Forecast-aware, compatibility-aware, reserve-constrained transfers + thermal/feeder-aware charging

Reports `mean ± std` across **11 metrics** (`Stockout %`, `Successful Swap %`, `Wait Time`, `Transfer Distance`, `Transfer Cost`, `Charging Util %`, `Battery Util %`, `Forecast MAE`, `Feasibility %`, `Execution Rate %`, `Outcome Deviation`) alongside sensitivity sweeps (`demandMultiplier`, `reserveFloor`, `transferCostMultiplier`).

---

## 8. REST API & RBAC Governance

The Express API ([`src/server/index.ts`](src/server/index.ts)) exposes state, assumptions, and controls while enforcing least-privilege permissions via the `x-swapwise-role` header (`network_ops_manager`, `station_operator`, `maintenance_engineer`, `ev_driver`, `executive_admin` — returning `HTTP 403` on unauthorised actions).

| Method & Endpoint | Responsibility | RBAC Guard |
| :--- | :--- | :--- |
| `GET /api/health` | Service status, tick, seed, model/rule versions, integrity pass boolean | Public |
| `GET /api/state` | Complete single-source-of-truth `NetworkStatePayload` | Public |
| `GET /api/assumptions` | Safety rules, RBAC matrix, and synthetic twin parameters | Public |
| `POST /api/simulation/step` | Advance simulation by `1..24` ticks (`+15m` per tick) | Public |
| `POST /api/simulation/reset` | Reset twin cleanly to a deterministic seed | Public |
| `POST /api/simulation/restore` | Restore a stored replay snapshot by tick | Public |
| `POST /api/simulation/scenario` | Trigger any disruption scenario + instant 6-tick counterfactual | `canTriggerScenarios` |
| `POST /api/weights` | Update `(α, β, γ, δ)` weights & re-solve pending recommendations | `canTuneWeights` |
| `POST /api/recommendations/:id/decide` | Approve, modify quantity (re-checked), or reject recommendation | `canApproveTransfers` |
| `POST /api/charging/:stationId/apply` | Apply SWAPWISE priority schedule to station charger slots | `canApplyCharging` |
| `POST /api/batteries/:batteryId/inspection` | Place or clear `inspection_hold` with qualified inspection note | `canManageInspections` |
| `POST /api/swap-assurance/query` | Compute arrival-time swap probability, wait time & alternatives | Public |
| `POST /api/swap-assurance/reserve` | Lock 1 compatible `available` pack into `reserved` state | `canReserveSwap` |
| `GET /api/forecast/evaluate` | Causal walk-forward evaluation (`?stationId=...&regime=...`) | Public |
| `POST /api/experiments/run` | Execute reproducible multi-seed benchmarks & sensitivity sweeps | Public |

---

## 9. Getting Started & Verification

### Prerequisites
- **Node.js** `v22+` (verified on `v24.18.1`)
- **npm** `v10+` (verified on `11.16.0`)

### Install & Run

```bash
# 1. Install dependencies
npm install

# 2. Typecheck client & server
npm run typecheck

# 3. Build production client (dist/client) & server (dist/server)
npm run build

# 4. Run full automated engine, integrity, benchmark & REST API test suite
npm test

# 5. Start production server (API + UI at http://localhost:3001)
npm start
```

For hot-reloading development (Express API on `:3001` + Vite HMR client on `:5173`):

```bash
npm run dev
```

### Automated Test Coverage ([`tests/engine.test.ts`](tests/engine.test.ts))
Running `npm test` executes 6 automated verification suites using Node's native test runner:
1. Strict 320-battery conservation & zero double-counting across scenario triggers and steps.
2. Exact deterministic reproducibility for identical seeds and disruption sequences.
3. Hard constraint enforcement (`inspection_hold` exclusion, `source_reserve_floor` preservation, RBAC check).
4. Arrival-time Swap Assurance probability drop under surge + live reservation state transitions.
5. Multi-seed Baseline A/B/C vs SWAPWISE benchmarks + 3 sensitivity sweeps.
6. Live Express HTTP API integration & RBAC `403` enforcement checks.

---

## 10. Guided 2-Minute Demo Walkthrough

1. Open `http://localhost:3001` and verify `INVARIANT: 320/320 OK` on **Overview**.
2. Click **`Trigger 45m Station B Shortage`** to inject a demand surge + 2 charger failures at `STN-02` and inspect the instant `Do Nothing vs SWAPWISE` counterfactual card.
3. Open **Live Map**, select **`STN-B`**, and inspect the amber proposed transfer arrow from **`STN-A`** (`Central Hub Depot`).
4. Open **Swap Assurance** for `STN-B` (`PACK-L2-48V`, `45 min` ETA) to observe the low arrival probability and higher-confidence alternative stations.
5. Open **Network Optimiser** to inspect the 4-term objective cost breakdown and why alternative plans were rejected (`source_reserve_floor` / `route_and_transport_capacity`).
6. Open **Incident Centre**, click **`Approve & Execute`**, then step **`+15m`** 3–4 times to watch the transfer move **`IN TRANSIT`**, restore `STN-B` inventory, lift Swap Assurance probability, and trigger **Predicted vs Actual Outcome Verification**.
7. Open **Analytics** and click **`Run Multi-Seed Benchmark`** to review multi-seed results across Baselines A, B, C, and SWAPWISE.

---

## 11. Safety Boundaries & Honest Limitations

- **Safety-Critical Boundaries:** SWAPWISE never bypasses BMS protections, never schedules charging above pack-specific power or thermal limits, and excludes `inspection_hold`/`unavailable` packs from every solver and driver estimate.
- **System Saturation:** Under severe city-wide surges (`> 1.5x` demand), neighbouring stations may also hit their safety reserve floors; SWAPWISE refuses unsafe transfers and falls back to driver redirect advisories.
- **Corridor Outages:** Simultaneous multi-link transport disruptions limit cross-station transfers to local smart charging reprioritisation.
- **Synthetic Data Scope:** Demand patterns, pack degradation, and telemetry are simulated; production deployment would require authorised operator telemetry feeds and field calibration.

---

## 12. Project Structure

```text
e:\CodeSmart
├── index.html
├── package.json
├── tsconfig.json
├── tsconfig.server.json
├── tsconfig.test.json
├── vite.config.ts
├── src/
│   ├── shared/
│   │   └── types.ts                  # Core domain models, states, provenance & API contracts
│   ├── engine/                       # Zero-UI deterministic simulation & intelligence core
│   │   ├── rng.ts                    # Mulberry32 seeded PRNG + Poisson/Gaussian samplers
│   │   ├── syntheticCity.ts          # 20 stations, 5 zones, road links & 320 battery packs
│   │   ├── integrity.ts              # 6-rule network conservation & reconciliation guards
│   │   ├── demandForecast.ts         # MA(4), Seasonal & Contextual+EWMA+CUSUM forecaster
│   │   ├── batteryHealth.ts          # Peer-cohort Z-score anomaly review indicators
│   │   ├── swapAssurance.ts          # Arrival-time probability & detour alternatives engine
│   │   ├── chargingScheduler.ts      # Thermal & feeder-constrained slot priority scheduler
│   │   ├── allocationSolver.ts       # Multi-objective constrained transfer/action solver
│   │   ├── orchestrator.ts           # 7-stage closed-loop workflow & outcome verifier
│   │   ├── simulator.ts              # Event-driven twin, 7 scenarios, counterfactuals & replay
│   │   └── experiments.ts            # Multi-seed Baseline A/B/C vs SWAPWISE benchmark runner
│   ├── server/
│   │   └── index.ts                  # Express REST API, RBAC middleware & static serving
│   └── client/                       # React 19 + Tailwind CSS v4 enterprise dashboard
│       ├── api.ts
│       ├── App.tsx
│       ├── index.css
│       ├── main.tsx
│       ├── components/
│       │   ├── NetworkMapSvg.tsx     # Interactive 20-station topology & corridor map
│       │   └── UiPrimitives.tsx      # KPI cards, badges, pipeline bar & custom SVG charts
│       └── screens/
│           ├── OverviewAndMapScreens.tsx
│           ├── StationsAndBatteriesScreens.tsx
│           ├── PredictionAndOptimiserScreens.tsx
│           ├── SwapAssuranceAndIncidentsScreens.tsx
│           └── SimulationAnalyticsAuditScreens.tsx
└── tests/
    └── engine.test.ts                # Automated engine, integrity, benchmark & API tests
```
