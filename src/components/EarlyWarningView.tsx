import React, { useEffect, useState } from 'react';
import { ArrowUpRight, Download, FileJson, FileSpreadsheet } from 'lucide-react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { EarlyWarningPoint, EarlyWarningSignal } from '../shared/types.ts';
import { api, downloadAuthenticatedFile } from '../lib/api.ts';
import { formatPct, formatRelativeTime, riskColor } from '../lib/format.ts';
import type { AppRoute } from './HomePage.tsx';

interface EarlyWarningViewProps {
  activeDatasetId?: string;
  activeDatasetName?: string;
  onNavigate: (route: AppRoute, options?: { accountId?: string }) => void;
}

const tooltipStyle = {
  backgroundColor: '#11121D',
  border: '1px solid #2D2944',
  borderRadius: '8px',
  fontSize: '12px',
  color: '#F0EFF8',
};

export function EarlyWarningView({
  activeDatasetId = 'DS-SIM-DEFAULT',
  activeDatasetName = 'Core Simulated Ecosystem',
  onNavigate,
}: EarlyWarningViewProps) {
  const [timeline, setTimeline] = useState<EarlyWarningPoint[]>([]);
  const [signals, setSignals] = useState<EarlyWarningSignal[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState<string | null>(null);
  const [exportMessage, setExportMessage] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    api
      .getEarlyWarning()
      .then((res) => {
        setTimeline(res.timeline);
        setSignals(res.signals);
      })
      .finally(() => setLoading(false));
  }, [activeDatasetId]);

  const handleExport = async (key: string, url: string, filename: string) => {
    setExporting(key);
    setExportMessage(null);
    try {
      await downloadAuthenticatedFile(url, filename);
      setExportMessage(`Exported ${filename}.`);
    } catch (err) {
      setExportMessage(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setExporting(null);
    }
  };

  if (loading) {
    return <div className="h-64 rounded-xl bg-[#171526] border border-[#252238] animate-pulse" />;
  }

  const latestObserved = [...timeline].reverse().find((t) => !t.isForecast);
  const latestForecast = timeline[timeline.length - 1];
  const avgLeadTime =
    signals.length > 0
      ? signals.reduce((s, sig) => s + sig.leadTimeHours, 0) / signals.length
      : 0;
  const safeId = activeDatasetId.toLowerCase().replace(/[^a-z0-9_-]/g, '-');

  return (
    <div className="space-y-6 pb-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[26px] font-semibold tracking-[-0.02em] text-[#F0EFF8]">
            Early Warning Engine
          </h1>
          <p className="text-[13px] text-[#9292A8] mt-1">
            {activeDatasetName} · Forecasting emerging risk on incomplete transaction networks — +24h/+48h projections are separated from observations
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[12px]">
          <button
            onClick={() =>
              handleExport(
                'signals-csv',
                '/api/early-warning/export?format=csv&type=signals',
                `trace-early-warning-signals-${safeId}.csv`,
              )
            }
            disabled={exporting !== null}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#171526] hover:bg-[#1E1B30] border border-[#252238] font-medium text-[#F0EFF8] whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5 text-[#00D5C0]" />
            {exporting === 'signals-csv' ? 'Exporting...' : 'Signals CSV'}
          </button>
          <button
            onClick={() =>
              handleExport(
                'timeline-csv',
                '/api/early-warning/export?format=csv&type=timeline',
                `trace-early-warning-timeline-${safeId}.csv`,
              )
            }
            disabled={exporting !== null}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#171526] hover:bg-[#1E1B30] border border-[#252238] font-medium text-[#F0EFF8] whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-[#F49A45]" />
            {exporting === 'timeline-csv' ? 'Exporting...' : 'Timeline CSV'}
          </button>
          <button
            onClick={() =>
              handleExport(
                'ew-json',
                '/api/early-warning/export?format=json',
                `trace-early-warning-${safeId}.json`,
              )
            }
            disabled={exporting !== null}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#171526] hover:bg-[#1E1B30] border border-[#252238] font-medium text-[#F0EFF8] whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            <FileJson className="w-3.5 h-3.5 text-[#A855F7]" />
            {exporting === 'ew-json' ? 'Exporting...' : 'Forecast JSON'}
          </button>
          <button
            onClick={() =>
              handleExport(
                'ds-csv',
                `/api/datasets/${encodeURIComponent(activeDatasetId)}/export?format=csv`,
                `trace-dataset-${safeId}.csv`,
              )
            }
            disabled={exporting !== null}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#11121D] hover:bg-[#1E1B30] border border-[#34304E] font-medium text-[#D8D6EB] whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5 text-[#9292A8]" />
            {exporting === 'ds-csv' ? 'Exporting...' : 'Dataset CSV'}
          </button>
        </div>
      </div>

      {exportMessage && (
        <div className="px-4 py-2 rounded-lg bg-[#11121D] border border-[#34304E] text-[12px] text-[#B5F7EE]">
          {exportMessage}
        </div>
      )}

      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-[#252238] rounded-xl bg-[#11121D] divide-y lg:divide-y-0 lg:divide-x divide-[#252238]">
        <div className="px-5 py-4">
          <div className="text-[12px] text-[#9292A8]">Observed risk (current)</div>
          <div className="font-mono text-[24px] font-semibold tabular-nums text-[#00D5C0] mt-1">
            {latestObserved ? formatPct(latestObserved.observedRisk, 1) : '—'}
          </div>
          <div className="text-[11px] text-[#6B6A82] mt-1">measured across completed slice</div>
        </div>
        <div className="px-5 py-4">
          <div className="text-[12px] text-[#9292A8]">Projected risk (+48h)</div>
          <div className="font-mono text-[24px] font-semibold tabular-nums text-[#F49A45] mt-1">
            {latestForecast ? formatPct(latestForecast.predictedRisk, 1) : '—'}
          </div>
          <div className="text-[11px] text-[#6B6A82] mt-1">
            band {latestForecast ? `${formatPct(latestForecast.uncertaintyLow, 0)}–${formatPct(latestForecast.uncertaintyHigh, 0)}` : '—'}
          </div>
        </div>
        <div className="px-5 py-4">
          <div className="text-[12px] text-[#9292A8]">Mean detection lead time</div>
          <div className="font-mono text-[24px] font-semibold tabular-nums text-[#A855F7] mt-1">
            {avgLeadTime.toFixed(1)}h
          </div>
          <div className="text-[11px] text-[#6B6A82] mt-1">ahead of threshold confirmation</div>
        </div>
        <div className="px-5 py-4">
          <div className="text-[12px] text-[#9292A8]">Active early signals</div>
          <div className="font-mono text-[24px] font-semibold tabular-nums text-[#F0EFF8] mt-1">
            {signals.length}
          </div>
          <div className="text-[11px] text-[#6B6A82] mt-1">
            {signals.filter((s) => s.isConfirmed).length} confirmed · {signals.filter((s) => !s.isConfirmed).length} emerging
          </div>
        </div>
      </div>

      {/* Main Predicted vs Observed Chart */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        <div className="xl:col-span-8 trace-surface rounded-xl p-5">
          <div className="mb-4">
            <h2 className="font-display text-[17px] font-semibold text-[#F0EFF8]">
              Predicted vs observed risk development
            </h2>
            <p className="text-[12px] text-[#9292A8]">
              Shaded envelope indicates epistemic uncertainty bounds; +24h and +48h windows are forward model projections
            </p>
          </div>
          <div className="h-[270px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={timeline} margin={{ top: 8, right: 16, left: -16, bottom: 0 }}>
                <defs>
                  <linearGradient id="ewUnc" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#A855F7" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#A855F7" stopOpacity={0.04} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="#201D33" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="label" stroke="#62627A" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis stroke="#62627A" fontSize={11} domain={[0, 1]} tickLine={false} axisLine={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Area type="monotone" dataKey="uncertaintyHigh" name="Uncertainty Upper" stroke="none" fill="url(#ewUnc)" />
                <Line type="monotone" dataKey="predictedRisk" name="Predicted Risk" stroke="#A855F7" strokeWidth={2.2} strokeDasharray="5 3" dot={{ r: 3 }} />
                <Line type="monotone" dataKey="observedRisk" name="Observed Risk" stroke="#00D5C0" strokeWidth={2.2} dot={{ r: 3 }} connectNulls={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="xl:col-span-4 trace-surface rounded-xl p-5">
          <div className="mb-4">
            <h2 className="font-display text-[17px] font-semibold text-[#F0EFF8]">Velocity &amp; concentration</h2>
            <p className="text-[12px] text-[#9292A8]">Co-evolving structural instability metrics</p>
          </div>
          <div className="h-[270px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={timeline} margin={{ top: 8, right: 10, left: -18, bottom: 0 }}>
                <CartesianGrid stroke="#201D33" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="label" stroke="#62627A" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis stroke="#62627A" fontSize={11} tickLine={false} axisLine={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Line type="monotone" dataKey="velocityIndex" name="Velocity Index" stroke="#F49A45" strokeWidth={2} dot={{ r: 2.5 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Signals Table */}
      <div className="trace-surface rounded-xl p-5">
        <h2 className="font-display text-[17px] font-semibold text-[#F0EFF8] mb-4">
          Emerging network signals
        </h2>
        <div className="divide-y divide-[#252238]">
          {signals.map((sig) => (
            <div key={sig.id} className="py-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-[14px] font-medium text-[#F0EFF8]">
                  <span>{sig.title}</span>
                  <span className="text-[12px] font-normal text-[#9292A8]">
                    · {sig.isConfirmed ? 'Observed' : 'Predicted (unconfirmed)'}
                  </span>
                </div>
                <p className="text-[13px] text-[#9292A8] mt-1">{sig.evidenceSummary}</p>
                <div className="text-[12px] text-[#706F88] mt-1 font-mono">
                  {sig.affectedAccounts.join(', ')} · {formatRelativeTime(sig.detectedAt)}
                </div>
              </div>

              <div className="flex items-center gap-6 shrink-0">
                <div className="text-right font-mono tabular-nums text-[12px]">
                  <div style={{ color: riskColor(sig.predictedRisk) }}>
                    Pred {formatPct(sig.predictedRisk, 0)} ±{formatPct(sig.uncertainty, 0)}
                  </div>
                  <div className="text-[#9292A8]">
                    Obs {formatPct(sig.observedRisk, 0)} · Lead {sig.leadTimeHours}h
                  </div>
                </div>
                <button
                  onClick={() => onNavigate('explain', { accountId: sig.affectedAccounts[0] })}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#11121D] hover:bg-[#1E1B30] border border-[#2D2944] text-[12px] text-[#F0EFF8] whitespace-nowrap cursor-pointer"
                >
                  Inspect
                  <ArrowUpRight className="w-3.5 h-3.5 text-[#00D5C0]" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
