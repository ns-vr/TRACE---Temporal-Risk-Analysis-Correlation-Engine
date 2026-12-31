# TRACE — Temporal Risk Analysis & Correlation Engine

TRACE is a financial intelligence platform for uncovering emerging anomalies across interconnected transaction networks through temporal graph analysis, machine learning benchmarks, early-warning forecasting, explainable AI, and human-led case investigation.

## Architecture

A static React app that deploys to Vercel. The API routes, ML engines and data store run in the visitor's browser (`src/server/`); data is saved in that browser's localStorage. There is no shared server or database, so sign-in is a demo gate, not real security.

- `api.ts`: in-browser API routes and simulated live stream
  - `ecosystem.ts`: Deterministic seeded synthetic financial ecosystem generator (`circular_flow`, `fan_in`, `layered_chain`, `rapid_passthrough`, `concentration_shift`), bounded DFS cycle detection, fan-in hotspot detection, label-propagation community detection, and 14-feature node extraction.
  - `mlEngine.ts`: Five real, trainable detection engines executed in the browser:
    1. **Rule-Based Graph Detector**
    2. **Isolation Forest** (unsupervised randomized path-length ensemble)
    3. **Gradient Boosted Trees** (log-loss gradient/Hessian boosting, XGBoost-style)
    4. **Static Graph Network (GCN)** (2-layer symmetrically normalized adjacency message passing)
    5. **Temporal Attention GNN** (time-decayed edge message passing with Monte Carlo dropout epistemic uncertainty)
  - `store.ts`: Persistent JSON metadata store (`localStorage`), `scrypt`-hashed admin credential setup & login with in-memory `Authorization: Bearer` sessions, audit logging, live WebSocket transaction ingestion, and CSV batch ingestion.

## Quick Start

```bash
npm install
npm run dev
```

Production build:

```bash
npm run build
npm run preview
```

Check TypeScript health:

```bash
npm run lint
```

## Key API Endpoints

- `GET /api/health` — service status, account & transaction counts
- `GET /api/overview?hours=` — KPIs, timeline, heatmap, risk histogram, communities, velocity, connectivity, model summary
- `GET /api/graph` — filtered directed graph, detected cycles, fan-in hotspots, communities
- `GET /api/accounts/:id` — account detail, incoming/outgoing transfers, peers, linked cases
- `GET /api/models` — all trained models, metrics, PR/ROC curves, experiment history
- `POST /api/models/train` — retrain selected model with custom features/hyperparameters
- `POST /api/models/activate` — switch live scoring pipeline
- `POST /api/experiments/run` — execute Experiment `A`–`F` or `ABLATION`
- `GET /api/early-warning` — time-windowed predicted vs observed risk & emerging signals
- `GET /api/explain/:accountId` — leave-one-out feature attributions & supporting evidence
- `POST /api/explain/counterfactual` — live score re-computation with ablated features/edges
- `GET / POST / PATCH /api/cases` — investigation case lifecycle & notes
- `POST /api/simulator/generate` — regenerate synthetic ecosystem & retrain models
- `POST /api/datasets/upload` — validate and add uploaded transaction batches
- `GET /api/export/transactions.csv` — formula-safe CSV export
- Local event stream —  `tx:created`, `metrics:updated`, and `notification:created` events

## Limitations & Enterprise Migration Path

- All default data is explicitly labeled **Simulated Research Sandbox** data generated deterministically with controlled patterns for reproducible evaluation.
- Model explanations are statistical indicators to assist human analysts, never proof of criminal activity.
- For large multi-node deployments (>10M edges), swap `src/server/store.ts` with PostgreSQL (cases, users, MLflow metadata), Neo4j (graph persistence & Cypher queries), and a dedicated Python FastAPI + PyTorch Geometric worker service.
