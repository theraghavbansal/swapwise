# SWAPWISE — The Intelligence Layer for Battery-Swapping Networks

> **Synthetic Prototype Notice:** SWAPWISE runs on a documented 20-station, 320-battery synthetic digital twin (`Seed #2027`). It is not connected to Battery Smart's live operational systems and does not claim access to private operator data.

## Core Architecture

SWAPWISE separates prediction, optimisation, simulation, and UI into strictly decoupled layers:

1. **Synthetic Network & Event-Driven Simulator (`src/engine/syntheticCity.ts`, `src/engine/simulator.ts`)**
   - 20 stations across 5 demand zones (`transport_hub`, `market`, `commercial`, `industrial`, `residential`) with bidirectional road transfer corridors (`TransferLink`), feeder kW caps, and heterogeneous charger slots.
   - 320 simulated batteries across 3 compatibility classes (`PACK-L2-48V`, `PACK-L3-72V`, `PACK-STD-60V`) and 2 chemistries (`LFP-Standard`, `NMC-HighRate`) in 7 mutually exclusive states (`available`, `reserved`, `charging`, `depleted`, `in_transit`, `inspection_hold`, `unavailable`).
   - Enforces all 6 Data Integrity Invariants (`src/engine/integrity.ts`) after every tick and mutation.

2. **Prediction & Health Intelligence (`src/engine/demandForecast.ts`, `src/engine/batteryHealth.ts`, `src/engine/swapAssurance.ts`)**
   - **Demand Forecasting**: Causal walk-forward evaluation (zero data leakage) comparing Rolling MA(4), Diurnal Seasonal Profile, and SWAPWISE Contextual + EWMA + CUSUM Surge Detector with empirical `P10–P90` uncertainty ribbons.
   - **Swap Assurance Engine**: Estimates arrival-time swap availability probability (`P(serviceable at arrival >= 1)`), expected wait time, uncertainty range, calibrated Brier score, live reservation locking, and detour-adjusted alternative stations.
   - **Battery Health Intelligence**: Peer-cohort Z-score & impedance/thermal drift review indicators explicitly tagged as human review signals—never overriding BMS interlocks or certifying pack safety.

3. **Constraint-Based Optimisers & Closed-Loop Orchestrator (`src/engine/chargingScheduler.ts`, `src/engine/allocationSolver.ts`, `src/engine/orchestrator.ts`)**
   - **Allocation Optimiser**: Minimises `α·Shortage + β·Transfer + γ·Charging + δ·Degradation` under hard constraints (`compatibility_match`, `serviceability_status`, `source_reserve_floor`, `route_and_transport_capacity`, `charger_and_pack_limits`, `inspection_hold_exclusion`) and produces explicit rejection reasons for every infeasible alternative.
   - **Closed-Loop Orchestrator**: Implements `Detect → Predict → Optimise → Approve → Execute → Verify → Learn` with provenance tracking and post-intervention outcome deviation verification.

4. **Multi-Seed Benchmark & Sensitivity Engine (`src/engine/experiments.ts`)**
   - Reproducibly benchmarks **Baseline A** (reactive local ops), **Baseline B** (static inventory threshold transfers), **Baseline C** (greedy SoC charging), and **SWAPWISE** across multiple seeds and sensitivity sweeps (`demandMultiplier`, `reserveFloor`, `transferCostMultiplier`).

5. **RBAC-Guarded REST API (`src/server/index.ts`) & 12-Screen Enterprise UI (`src/client/`)**
   - Screens: Overview, Live Map, Stations, Batteries, Demand Intelligence, Charging Optimiser, Network Optimiser, Swap Assurance, Incident Centre, Simulation Lab, Analytics, and Audit & Settings.

## Commands

```bash
# Typecheck client & server
npm run typecheck

# Build production client & server
npm run build

# Run full automated engine + REST API + RBAC test suite
npm test

# Start production server (serves API + built UI on http://localhost:3001)
npm start

# Start development API + Vite HMR client (API :3001, Web :5173)
npm run dev
```
