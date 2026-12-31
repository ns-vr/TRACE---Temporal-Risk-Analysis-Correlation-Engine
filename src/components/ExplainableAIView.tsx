import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, RotateCcw } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  AccountNode,
  CounterfactualResult,
  ExplanationResult,
  ModelId,
} from '../shared/types.ts';
import { api } from '../lib/api.ts';
import { formatCurrency, formatPct, modelShortLabel, patternLabel, riskColor, riskLabel } from '../lib/format.ts';

interface ExplainableAIViewProps {
  activeDatasetId?: string;
  initialAccountId?: string;
}

const MODEL_IDS: ModelId[] = ['temporal_gnn', 'static_gcn', 'xgboost', 'isolation_forest', 'rule_based'];

const tooltipStyle = {
  backgroundColor: '#11121D',
  border: '1px solid #2D2944',
  borderRadius: '8px',
  fontSize: '12px',
  color: '#F0EFF8',
};

export function ExplainableAIView({ activeDatasetId, initialAccountId }: ExplainableAIViewProps) {
  const [accounts, setAccounts] = useState<AccountNode[]>([]);
  const [accountId, setAccountId] = useState<string>(initialAccountId || '');
  const [modelId, setModelId] = useState<ModelId>('temporal_gnn');
  const [explanation, setExplanation] = useState<ExplanationResult | null>(null);
  const [loading, setLoading] = useState(true);

  const [removedFeatures, setRemovedFeatures] = useState<string[]>([]);
  const [removedEdgeIds, setRemovedEdgeIds] = useState<string[]>([]);
  const [cfResult, setCfResult] = useState<CounterfactualResult | null>(null);
  const [cfRunning, setCfRunning] = useState(false);

  useEffect(() => {
    api.getGraph({ minRisk: 0 }).then((g) => {
      const sorted = [...g.nodes].sort((a, b) => b.riskScore - a.riskScore);
      setAccounts(sorted);
      if (sorted.length > 0) {
        setAccountId((prev) => {
          if (initialAccountId && sorted.some((a) => a.id === initialAccountId)) return initialAccountId;
          if (prev && sorted.some((a) => a.id === prev)) return prev;
          return sorted[0].id;
        });
      }
    });
  }, [activeDatasetId, initialAccountId]);

  useEffect(() => {
    if (initialAccountId) setAccountId(initialAccountId);
  }, [initialAccountId]);

  const loadExplanation = useCallback(async () => {
    if (!accountId) return;
    setLoading(true);
    setCfResult(null);
    setRemovedFeatures([]);
    setRemovedEdgeIds([]);
    try {
      const res = await api.getExplanation(accountId, modelId);
      setExplanation(res);
    } finally {
      setLoading(false);
    }
  }, [accountId, modelId]);

  useEffect(() => {
    loadExplanation();
  }, [loadExplanation]);

  const handleRunCounterfactual = async () => {
    if (!accountId) return;
    setCfRunning(true);
    try {
      const res = await api.runCounterfactual({
        accountId,
        modelId,
        removedFeatures,
        removedEdgeIds,
      });
      setCfResult(res);
    } finally {
      setCfRunning(false);
    }
  };

  const toggleFeature = (key: string) => {
    setRemovedFeatures((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };

  const toggleEdge = (id: string) => {
    setRemovedEdgeIds((prev) => (prev.includes(id) ? prev.filter((k) => k !== id) : [...prev, id]));
  };

  return (
    <div className="space-y-6 pb-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[26px] font-semibold tracking-[-0.02em] text-[#F0EFF8]">
            Explainable AI &amp; Counterfactuals
          </h1>
          <p className="text-[13px] text-[#9292A8] mt-1">
            Leave-one-out feature attribution and live what-if perturbation directly on the trained backend model
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            className="px-3 py-1.5 rounded-lg bg-[#11121D] border border-[#252238] text-[13px] text-[#F0EFF8] focus:outline-none focus:border-[#A855F7]"
          >
            {accounts.slice(0, 40).map((a) => (
              <option key={a.id} value={a.id}>
                {a.id} · {a.label} ({formatPct(a.riskScore, 0)})
              </option>
            ))}
          </select>

          <select
            value={modelId}
            onChange={(e) => setModelId(e.target.value as ModelId)}
            className="px-3 py-1.5 rounded-lg bg-[#11121D] border border-[#252238] text-[13px] text-[#F0EFF8] focus:outline-none focus:border-[#A855F7]"
          >
            {MODEL_IDS.map((id) => (
              <option key={id} value={id}>
                {modelShortLabel(id)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {loading && <div className="h-64 rounded-xl bg-[#171526] border border-[#252238] animate-pulse" />}

      {!loading && explanation && (
        <>
          {/* Summary Banner */}
          <div className="grid grid-cols-1 md:grid-cols-4 border border-[#252238] rounded-xl bg-[#11121D] divide-y md:divide-y-0 md:divide-x divide-[#252238]">
            <div className="px-5 py-4">
              <div className="text-[12px] text-[#9292A8]">Subject account</div>
              <div className="text-[16px] font-medium text-[#F0EFF8] mt-1 truncate">{explanation.accountLabel}</div>
              <div className="font-mono text-[12px] text-[#706F88]">{explanation.accountId}</div>
            </div>
            <div className="px-5 py-4">
              <div className="text-[12px] text-[#9292A8]">Model prediction</div>
              <div
                className="font-mono text-[24px] font-semibold tabular-nums mt-0.5"
                style={{ color: riskColor(explanation.predictedRisk) }}
              >
                {formatPct(explanation.predictedRisk, 1)}
              </div>
              <div className="text-[11px] text-[#706F88]">{riskLabel(explanation.riskLevel)} · {explanation.modelName}</div>
            </div>
            <div className="px-5 py-4">
              <div className="text-[12px] text-[#9292A8]">95% uncertainty interval</div>
              <div className="font-mono text-[20px] font-semibold text-[#F0EFF8] tabular-nums mt-1">
                {formatPct(explanation.confidenceInterval[0], 0)} – {formatPct(explanation.confidenceInterval[1], 0)}
              </div>
              <div className="text-[11px] text-[#706F88]">std dev ±{formatPct(explanation.uncertainty, 1)}</div>
            </div>
            <div className="px-5 py-4 flex items-center">
              <p className="text-[12px] text-[#9292A8] leading-relaxed">{explanation.disclaimer}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
            {/* Feature Attribution Chart */}
            <div className="xl:col-span-7 trace-surface rounded-xl p-5">
              <h2 className="font-display text-[17px] font-semibold text-[#F0EFF8] mb-1">
                Contributing feature attributions
              </h2>
              <p className="text-[12px] text-[#9292A8] mb-4">
                Exact score delta when each feature is replaced with the network baseline mean
              </p>
              <div className="h-[270px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={explanation.contributions}
                    layout="vertical"
                    margin={{ top: 4, right: 20, left: 20, bottom: 0 }}
                  >
                    <CartesianGrid stroke="#201D33" strokeDasharray="3 3" horizontal={false} />
                    <XAxis type="number" stroke="#62627A" fontSize={11} />
                    <YAxis dataKey="label" type="category" stroke="#B3B1C8" fontSize={11} width={150} />
                    <ReferenceLine x={0} stroke="#62627A" />
                    <Tooltip contentStyle={tooltipStyle} />
                    <Bar dataKey="contribution" name="Score Delta" radius={[0, 4, 4, 0]}>
                      {explanation.contributions.map((c) => (
                        <Cell key={c.feature} fill={c.contribution >= 0 ? '#FF5364' : '#00D5C0'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Counterfactual Analysis Workbench */}
            <div className="xl:col-span-5 trace-surface rounded-xl p-5 flex flex-col justify-between space-y-4">
              <div className="space-y-4">
                <div className="flex items-start justify-between">
                  <div>
                    <h2 className="font-display text-[17px] font-semibold text-[#F0EFF8]">
                      Counterfactual simulator
                    </h2>
                    <p className="text-[12px] text-[#9292A8]">
                      Select features or transactions to remove and re-score live
                    </p>
                  </div>
                  {(removedFeatures.length > 0 || removedEdgeIds.length > 0) && (
                    <button
                      onClick={() => {
                        setRemovedFeatures([]);
                        setRemovedEdgeIds([]);
                        setCfResult(null);
                      }}
                      className="inline-flex items-center gap-1 text-[12px] text-[#9292A8] hover:text-[#F0EFF8] cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Clear
                    </button>
                  )}
                </div>

                <div>
                  <div className="text-[12px] text-[#9292A8] mb-2">Ablate features (replace with peer baseline)</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[12px]">
                    {explanation.contributions.slice(0, 6).map((c) => (
                      <label
                        key={c.feature}
                        className={`flex items-center gap-2 px-2.5 py-1.5 rounded-md border cursor-pointer ${
                          removedFeatures.includes(c.feature)
                            ? 'bg-[#A855F7]/15 border-[#A855F7] text-[#F0EFF8]'
                            : 'bg-[#11121D] border-[#252238] text-[#B3B1C8]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={removedFeatures.includes(c.feature)}
                          onChange={() => toggleFeature(c.feature)}
                          className="accent-[#A855F7]"
                        />
                        <span className="truncate">{c.label}</span>
                      </label>
                    ))}
                  </div>
                </div>

                {explanation.suspiciousPaths.length > 0 && (
                  <div>
                    <div className="text-[12px] text-[#9292A8] mb-2">Remove linked path transactions</div>
                    <div className="space-y-1.5 max-h-[110px] overflow-y-auto">
                      {explanation.suspiciousPaths[0].edgeIds.slice(0, 5).map((eid) => (
                        <label
                          key={eid}
                          className={`flex items-center gap-2 px-2.5 py-1.5 rounded-md border text-[12px] font-mono cursor-pointer ${
                            removedEdgeIds.includes(eid)
                              ? 'bg-[#F49A45]/15 border-[#F49A45] text-[#F0EFF8]'
                              : 'bg-[#11121D] border-[#252238] text-[#B3B1C8]'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={removedEdgeIds.includes(eid)}
                            onChange={() => toggleEdge(eid)}
                            className="accent-[#F49A45]"
                          />
                          <span>Exclude {eid}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                {cfResult && (
                  <div className="p-3.5 rounded-lg bg-[#11121D] border border-[#34304E] space-y-2">
                    <div className="flex items-center justify-between font-mono tabular-nums text-[14px]">
                      <span className="text-[#9292A8]">{formatPct(cfResult.originalScore, 1)}</span>
                      <span className="text-[#706F88]">→</span>
                      <span style={{ color: riskColor(cfResult.counterfactualScore) }} className="font-semibold">
                        {formatPct(cfResult.counterfactualScore, 1)}
                      </span>
                      <span
                        className="text-[12px]"
                        style={{ color: cfResult.delta <= 0 ? '#00D5C0' : '#FF5364' }}
                      >
                        ({cfResult.delta >= 0 ? '+' : ''}{(cfResult.delta * 100).toFixed(1)} pts)
                      </span>
                    </div>
                    <p className="text-[12px] text-[#B3B1C8] leading-relaxed">{cfResult.interpretation}</p>
                  </div>
                )}
              </div>

              <button
                onClick={handleRunCounterfactual}
                disabled={cfRunning}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#A855F7] hover:bg-[#9333EA] text-[#F0EFF8] text-sm font-medium cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-4 h-4 ${cfRunning ? 'animate-spin' : ''}`} />
                {cfRunning ? 'Re-scoring...' : 'Run counterfactual'}
              </button>
            </div>
          </div>

          {/* Evidence + Behavioural Deviations + Suspicious Paths */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 trace-surface rounded-xl p-5 space-y-3">
              <h2 className="font-display text-[16px] font-semibold text-[#F0EFF8]">Supporting analytical evidence</h2>
              <ul className="space-y-2 text-[13px] text-[#B3B1C8]">
                {explanation.supportingEvidence.map((ev, idx) => (
                  <li key={idx} className="pb-2 border-b border-[#201D33] last:border-b-0">
                    {ev}
                  </li>
                ))}
              </ul>
              {explanation.suspiciousPaths.length > 0 && (
                <div className="pt-2">
                  <h3 className="text-[12px] font-medium text-[#9292A8] mb-2">Detected subgraph paths</h3>
                  {explanation.suspiciousPaths.map((p) => (
                    <div key={p.id} className="p-3 rounded-lg bg-[#11121D] border border-[#252238] text-[12px] mb-2">
                      <div className="flex justify-between text-[#F0EFF8] font-medium mb-1">
                        <span>{p.id} · {patternLabel(p.type)}</span>
                        <span className="font-mono">{formatCurrency(p.totalAmount)}</span>
                      </div>
                      <div className="font-mono text-[11px] text-[#9292A8] break-all">
                        {p.nodes.join(' → ')} ({p.spanHours}h span)
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="lg:col-span-7 trace-surface rounded-xl p-5">
              <h2 className="font-display text-[16px] font-semibold text-[#F0EFF8] mb-3">
                Historical behavioural deviations
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full text-[13px] tabular-nums">
                  <thead>
                    <tr className="text-[#9292A8] border-b border-[#252238] text-left">
                      <th className="py-2 pr-3 font-medium">Metric</th>
                      <th className="py-2 px-2 font-medium text-right">Current</th>
                      <th className="py-2 px-2 font-medium text-right">Peer Baseline</th>
                      <th className="py-2 px-2 font-medium text-right">Unit</th>
                      <th className="py-2 pl-2 font-medium text-right">Z-Score</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#201D33]">
                    {explanation.historicalDeviations.map((dev) => (
                      <tr key={dev.metric}>
                        <td className="py-2.5 pr-3 text-[#F0EFF8]">{dev.metric}</td>
                        <td className="py-2.5 px-2 text-right font-mono text-[#F0EFF8]">{dev.current}</td>
                        <td className="py-2.5 px-2 text-right font-mono text-[#9292A8]">{dev.baseline}</td>
                        <td className="py-2.5 px-2 text-right text-[#706F88]">{dev.unit}</td>
                        <td
                          className="py-2.5 pl-2 text-right font-mono font-medium"
                          style={{ color: Math.abs(dev.zScore) >= 1.5 ? '#F49A45' : '#00D5C0' }}
                        >
                          {dev.zScore >= 0 ? '+' : ''}{dev.zScore}σ
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
