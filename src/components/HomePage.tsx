import React from 'react';
import {
  Activity,
  ArrowRight,
  Database,
  FlaskConical,
  Network,
  Sparkles,
} from 'lucide-react';
import type { AuthSession, PublicStats } from '../shared/types.ts';
import { TraceLogo } from './TraceLogo.tsx';
import { OrbitalNetworkHero } from './OrbitalNetworkHero.tsx';

export type AppRoute =
  | 'home'
  | 'overview'
  | 'network'
  | 'lab'
  | 'early-warning'
  | 'explain'
  | 'cases'
  | 'data';

interface HomePageProps {
  stats: PublicStats | null;
  session: AuthSession | null;
  onGetStarted: () => void;
  onLogin: () => void;
  onEnterDashboard: (route?: AppRoute) => void;
}

const CAPABILITIES = [
  {
    icon: Network,
    title: 'Interactive Graph Explorer',
    description:
      'Traverse directed multi-institution transfer graphs with cycle detection, fan-in hotspots, community coloring, timeline playback, and high-resolution PNG/SVG export.',
    accent: '#00D5C0',
    target: 'network' as AppRoute,
  },
  {
    icon: FlaskConical,
    title: 'ML Research Laboratory',
    description:
      'Train and benchmark Rule-Based, Isolation Forest, XGBoost-style, Static GCN, and Temporal Attention GNN models with reproducible Experiments A–F and ablation studies.',
    accent: '#A855F7',
    target: 'lab' as AppRoute,
  },
  {
    icon: Activity,
    title: 'Early Warning Engine',
    description:
      'Track evolving risk trajectories, velocity surges, and concentration shifts across incomplete windows with explicit uncertainty intervals.',
    accent: '#F49A45',
    target: 'early-warning' as AppRoute,
  },
  {
    icon: Sparkles,
    title: 'Explainable AI & Counterfactuals',
    description:
      'Inspect leave-one-out feature attributions, detected subgraph paths, and run live what-if counterfactual re-scoring directly against the trained model.',
    accent: '#00D5C0',
    target: 'explain' as AppRoute,
  },
  {
    icon: Database,
    title: 'CSV & JSON Dataset Pipeline',
    description:
      'Upload, preview, validate, column-map, activate, export, and delete custom transaction datasets — or generate controlled synthetic ecosystems on demand.',
    accent: '#A855F7',
    target: 'data' as AppRoute,
  },
];

export function HomePage({
  stats,
  session,
  onGetStarted,
  onLogin,
  onEnterDashboard,
}: HomePageProps) {
  return (
    <div className="min-h-screen bg-[#090A12] text-[#F0EFF8] flex flex-col">
      {/* Top Bar Contract: Brand — Clean single-line links — 1 primary action */}
      <header className="sticky top-0 z-30 h-16 px-6 lg:px-10 bg-[#090A12]/90 border-b border-[#252238] flex items-center justify-between gap-8">
        <a href="#top" className="shrink-0">
          <TraceLogo size={26} showWordmark />
        </a>

        <nav className="hidden md:flex items-center gap-7 text-[13px] font-medium text-[#9292A8]">
          <a href="#metrics" className="hover:text-[#F0EFF8] transition-colors whitespace-nowrap shrink-0">Live Metrics</a>
          <a href="#capabilities" className="hover:text-[#F0EFF8] transition-colors whitespace-nowrap shrink-0">Capabilities</a>
          <a href="#methodology" className="hover:text-[#F0EFF8] transition-colors whitespace-nowrap shrink-0">Methodology</a>
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          {session ? (
            <button
              onClick={() => onEnterDashboard('overview')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#A855F7] hover:bg-[#9333EA] text-[13px] font-medium text-[#F0EFF8] whitespace-nowrap shrink-0 cursor-pointer"
            >
              Open Dashboard
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              onClick={onLogin}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#171526] hover:bg-[#1E1B30] border border-[#34304E] text-[13px] font-medium text-[#F0EFF8] whitespace-nowrap shrink-0 cursor-pointer"
            >
              Login
            </button>
          )}
        </div>
      </header>

      <main id="top" className="flex-1 max-w-[1380px] w-full mx-auto px-5 sm:px-8 lg:px-10 py-8 lg:py-10 space-y-16">
        {/* Futuristic 3D Orbital Hero */}
        <section className="relative rounded-2xl border border-[#252238] bg-[#0B0C16] overflow-hidden min-h-[540px] lg:min-h-[600px] flex items-center">
          <div className="absolute inset-0 lg:left-[26%] pointer-events-auto">
            <OrbitalNetworkHero riskRatio={stats ? stats.anomaliesIdentified / Math.max(1, stats.totalTransactions) : 0.14} />
          </div>

          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                'linear-gradient(90deg, rgba(9,10,18,0.97) 0%, rgba(9,10,18,0.88) 40%, rgba(9,10,18,0.22) 74%, rgba(9,10,18,0.08) 100%)',
            }}
          />

          <div className="relative z-10 max-w-2xl px-7 py-14 sm:px-12 lg:px-16">
            <p className="text-[13px] font-medium tracking-wide text-[#9292A8] mb-5">
              Temporal Risk Analysis &amp; Correlation Engine
            </p>

            <h1
              className="font-display text-[#F0EFF8] font-semibold tracking-[-0.03em] leading-[1.05] mb-5"
              style={{ fontSize: 'clamp(2.5rem, 4.4vw, 3.85rem)', textWrap: 'balance' }}
            >
              See the patterns money leaves behind.
            </h1>

            <p className="text-[16px] leading-[1.65] text-[#B3B1C8] max-w-[54ch] mb-9">
              Temporal graph intelligence for uncovering emerging financial anomalies across interconnected transaction networks.
            </p>

            <div className="flex flex-wrap items-center gap-3.5">
              <button
                onClick={session ? () => onEnterDashboard('overview') : onGetStarted}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-[#A855F7] hover:bg-[#9333EA] text-[#F0EFF8] text-[14px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {session ? 'Enter Intelligence Terminal' : 'Get Started'}
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                onClick={session ? () => onEnterDashboard('lab') : onLogin}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-[#171526] hover:bg-[#1E1B30] border border-[#34304E] text-[#F0EFF8] text-[14px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {session ? 'Open Research Lab' : 'Login to Workspace'}
              </button>
            </div>
          </div>
        </section>

        {/* Public Live Backend Metrics Strip */}
        <section id="metrics" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#9292A8]">
            <span>Active backend telemetry · Simulated Research Sandbox</span>
            <span>
              {stats ? `${stats.modelCount} trained models · ${stats.datasetsAvailable} dataset(s)` : 'Connecting to backend...'}
            </span>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-5 border border-[#252238] rounded-xl bg-[#11121D] divide-y md:divide-y-0 md:divide-x divide-[#252238]">
            {[
              { label: 'Transactions processed', value: stats ? stats.totalTransactions.toLocaleString() : '—' },
              { label: 'Accounts monitored', value: stats ? stats.monitoredAccounts.toLocaleString() : '—' },
              { label: 'Active connections', value: stats ? stats.activeConnections.toLocaleString() : '—' },
              { label: 'Anomalies identified', value: stats ? stats.anomaliesIdentified.toLocaleString() : '—', color: '#F49A45' },
              { label: 'Top holdout F1', value: stats ? stats.topModelF1.toFixed(3) : '—', color: '#00D5C0' },
            ].map((item) => (
              <div key={item.label} className="px-5 py-5">
                <div className="text-[12px] text-[#9292A8] mb-1.5">{item.label}</div>
                <div
                  className="font-mono text-[25px] font-semibold tracking-tight tabular-nums leading-none"
                  style={{ color: item.color ?? '#F0EFF8' }}
                >
                  {item.value}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Platform Capabilities */}
        <section id="capabilities" className="space-y-6">
          <div className="max-w-xl">
            <h2 className="font-display text-[26px] font-semibold tracking-[-0.02em] text-[#F0EFF8]">
              An integrated intelligence workspace
            </h2>
            <p className="text-[14px] text-[#9292A8] mt-1.5 leading-relaxed">
              Every module executes directly against the backend graph engine, ML models, and case investigation store.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {CAPABILITIES.map((cap) => {
              const Icon = cap.icon;
              return (
                <button
                  key={cap.title}
                  onClick={() => (session ? onEnterDashboard(cap.target) : onGetStarted())}
                  className="text-left trace-surface hover:border-[#3A3558] rounded-xl p-6 transition-colors flex flex-col justify-between gap-4 cursor-pointer"
                >
                  <div>
                    <Icon className="w-5 h-5 mb-4" style={{ color: cap.accent }} />
                    <h3 className="font-display text-[17px] font-semibold text-[#F0EFF8] mb-2">{cap.title}</h3>
                    <p className="text-[13px] leading-[1.6] text-[#9292A8]">{cap.description}</p>
                  </div>
                  <span className="inline-flex items-center gap-1 text-[12px] font-medium" style={{ color: cap.accent }}>
                    {session ? 'Open module' : 'Get started'}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Methodology & Honest Research Standard */}
        <section id="methodology" className="trace-panel rounded-2xl p-7 lg:p-9 grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="space-y-2">
            <h3 className="font-display text-[16px] font-semibold text-[#F0EFF8]">Real ML, honest benchmarks</h3>
            <p className="text-[13px] leading-[1.6] text-[#9292A8]">
              Holdout Precision, Recall, F1, PR-AUC, ROC-AUC, Brier score, and ECE are computed live on the active dataset. Unlabeled CSV/JSON uploads transparently disclose structural proxy scoring.
            </p>
          </div>
          <div className="space-y-2">
            <h3 className="font-display text-[16px] font-semibold text-[#F0EFF8]">Human-in-the-loop decisions</h3>
            <p className="text-[13px] leading-[1.6] text-[#9292A8]">
              Anomaly scores and feature attributions prioritize analyst review and are never presented as proof of criminal activity. Investigators retain full authority over case determinations.
            </p>
          </div>
          <div className="space-y-2">
            <h3 className="font-display text-[16px] font-semibold text-[#F0EFF8]">Protected workspace access</h3>
            <p className="text-[13px] leading-[1.6] text-[#9292A8]">
              Operational endpoints, dataset uploads, model runs, and investigation records require server-verified authentication with scrypt password hashing and full audit logging.
            </p>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#252238] py-7 px-6 lg:px-10 mt-10">
        <div className="max-w-[1380px] mx-auto flex flex-wrap items-center justify-between gap-4 text-[12px] text-[#706F88]">
          <span>TRACE — Temporal Risk Analysis &amp; Correlation Engine</span>
          <span>Research sandbox data only · No real PII</span>
        </div>
      </footer>
    </div>
  );
}
