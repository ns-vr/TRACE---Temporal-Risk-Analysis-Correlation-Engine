# TRACE
### Temporal Risk Analysis & Correlation Engine

**Financial risk rarely appears in a single transaction. It emerges in the connections between them.**

TRACE is a browser-based financial intelligence research platform that analyses transaction networks over time to surface suspicious patterns, emerging risk signals, and explainable investigative leads.

[**Launch TRACE ↗**](https://trace-temporal-risk-analysis-correl.vercel.app) · [Source code](https://github.com/ns-vr/TRACE---Temporal-Risk-Analysis-Correlation-Engine)

---

## What TRACE does

- **Map transaction networks** — explore connected accounts, flows, cycles, fan-in hotspots, and communities.
- **Detect anomalies** — compare five trainable engines: rule-based graph detection, Isolation Forest, Gradient Boosted Trees, GCN, and Temporal Attention GNN.
- **Track risk over time** — inspect early-warning signals, temporal trends, and emerging patterns.
- **Explain the signal** — examine feature attributions, supporting evidence, and counterfactual changes.
- **Investigate, don't just alert** — turn suspicious activity into reviewable cases, add analyst notes, and export transaction data.
- **Experiment reproducibly** — generate controlled synthetic transaction ecosystems, run experiments, and compare model performance.

## Under the hood

| Layer | Technology |
|---|---|
| Interface | React, TypeScript, Vite |
| Network visualisation | Cytoscape.js |
| Charts | Recharts |
| Motion & 3D | Framer Motion, Three.js |
| Data processing | Papa Parse, Zod |
| ML & graph analysis | In-browser custom detection engines |

## Run locally

```bash
git clone https://github.com/ns-vr/TRACE---Temporal-Risk-Analysis-Correlation-Engine.git
cd TRACE---Temporal-Risk-Analysis-Correlation-Engine
npm install
npm run dev
```

Production build and checks:

```bash
npm run build
npm run preview
npm run lint
```

## Research sandbox

TRACE ships with **deterministically generated synthetic financial data** designed to create controlled transaction behaviours for repeatable exploration and model comparisons. You can also upload transaction datasets through the interface.

The current deployment is a browser-based prototype: application data is stored in the visitor's local storage, and sign-in is a demonstration access gate—not production authentication. Model outputs are risk indicators for human review, **not proof of money laundering or criminal activity**. Do not upload sensitive real-world financial or personal data.

---

**TRACE turns transaction data into connected intelligence — and connected intelligence into leads worth investigating.**
