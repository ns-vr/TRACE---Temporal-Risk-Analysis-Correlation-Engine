# TRACE
### Temporal Risk Analysis & Correlation Engine

> **A suspicious transaction is a clue. A suspicious network is a story. TRACE helps uncover it.**

[**Explore the live platform ↗**](https://trace-temporal-risk-analysis-correl.vercel.app) · [View source code](https://github.com/ns-vr/TRACE---Temporal-Risk-Analysis-Correlation-Engine)

TRACE is an applied machine-learning research project exploring how financial crime risk can be identified from the **relationships, timing, and behaviour surrounding transactions**—not just from individual payments.

## The problem

Money laundering rarely happens as one obviously suspicious transfer. Funds can move through multiple accounts, split into smaller payments, converge from different sources, or circulate through connected entities over time.

Traditional transaction-level checks and static rules can struggle to capture this wider context. A payment may look ordinary in isolation while its position in a network—or its timing relative to other payments—reveals a pattern worth investigating.

## The gap TRACE explores

**How can we combine graph structure, temporal behaviour, and machine learning to identify emerging risk patterns earlier, while keeping the signals interpretable for human investigators?**

TRACE approaches this as a network-and-time problem. It analyses who transacts with whom, how money moves through connected accounts, and how those behaviours evolve across time windows. The goal is not to automatically label someone as criminal; it is to surface stronger, explainable leads for investigation.

## The machine-learning approach

TRACE brings together five detection approaches so their signals and behaviour can be explored side by side:

| Model | Role |
|---|---|
| Rule-Based Graph Detector | Identifies structural patterns such as cycles and concentrated flows |
| Isolation Forest | Flags unusual account-level behaviour without requiring labelled examples |
| Gradient Boosted Trees | Learns non-linear relationships across engineered risk features |
| Graph Convolutional Network (GCN) | Uses neighbouring account information to build graph-aware representations |
| Temporal Attention GNN | Combines time-sensitive graph messages to examine evolving network behaviour and uncertainty |

**Feature focus:** transaction velocity and frequency, amount patterns, incoming/outgoing activity, account connectivity, flow concentration, cyclic relationships, fan-in/fan-out behaviour, community structure, and time-decayed interactions.

TRACE also includes model training, experiment comparisons, feature attribution, supporting evidence, and counterfactual analysis to help examine *why* an account or pattern received a risk signal.

## From detection to investigation

- **Network intelligence:** visualise connected accounts, transaction flows, cycles, hotspots, and communities.
- **Temporal monitoring:** explore changing risk signals and early-warning patterns across time windows.
- **Model experimentation:** retrain detection engines and compare experiment results.
- **Explainability:** inspect feature contributions and test how removing selected features or edges changes a score.
- **Case management:** turn alerts into reviewable cases with investigation notes and exportable data.

## Why it matters to fintech

For banks, payment providers, and fintech platforms, transaction volumes and interconnected payment rails make it difficult to spot patterns by reviewing payments one at a time. A graph-and-temporal approach could help risk teams prioritise unusual networks, investigate suspicious flows sooner, reduce dependence on isolated rule triggers, and give analysts more context behind an alert.

TRACE explores a path towards **more contextual, adaptive, and explainable AML monitoring**—with human judgement remaining central to the decision.

## Technology

| Area | Stack |
|---|---|
| Frontend | React, TypeScript, Vite |
| Graph visualisation | Cytoscape.js |
| Charts & analytics UI | Recharts |
| Motion & 3D | Framer Motion, Three.js |
| Data handling & validation | Papa Parse, Zod |
| Detection & graph analysis | Custom in-browser ML and graph engines |

## Run locally

```bash
git clone https://github.com/ns-vr/TRACE---Temporal-Risk-Analysis-Correlation-Engine.git
cd TRACE---Temporal-Risk-Analysis-Correlation-Engine
npm install
npm run dev
```

For a production build and type check:

```bash
npm run build
npm run lint
npm run preview
```

## Research scope & limitations

TRACE currently runs as a **browser-based research prototype**. Its default ecosystem is deterministic synthetic data designed for controlled, repeatable experiments; transaction datasets can also be uploaded. Application data is stored in browser local storage, and sign-in is a demonstration access gate—not production-grade authentication or a shared backend.

Model outputs are experimental risk indicators, not proof of money laundering or criminal activity. They require validation on representative, appropriately governed real-world data before operational use. Do not upload sensitive financial or personal information.

---

**TRACE — connecting transactions, behaviour, and time to make financial risk easier to investigate.**
