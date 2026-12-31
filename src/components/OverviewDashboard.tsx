import React, { useMemo, useState } from 'react';
import { Download, Play, Pause, Zap } from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { downloadAuthenticatedFile } from '../lib/api.ts';
import type { OverviewPayload } from '../shared/types.ts';
import { formatCurrency, formatPct, modelShortLabel } from '../lib/format.ts';
import type { AppRoute } from './HomePage.tsx';

interface OverviewDashboardProps {
  overview: OverviewPayload | null;
  activeDatasetName?: string;
  timeRangeHours: number;
  onChangeTimeRange: (hours: number) => void;
  onToggleLive: (active: boolean) => void;
  onInjectBurst: () => void;
  onNavigate: (route: AppRoute, options?: { minRisk?: number }) => void;
}

const TIME_RANGES = [
  { label: '24h', hours: 24 },
  { label: '72h', hours: 72 },
  { label: '7d', hours: 168 },
  { label: '14d', hours: 0 },
];

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const HOURS = [0, 3, 6, 9, 12, 15, 18, 21];

const tooltipStyle = {
  backgroundColor: '#11121D',
  border: '1px solid #2D2944',
  borderRadius: '8px',
  fontSize: '12px',
  color: '#F0EFF8',
};

export function OverviewDashboard({
  overview,
  activeDatasetName,
  timeRangeHours,
  onChangeTimeRange,
  onToggleLive,
  onInjectBurst,
  onNavigate,
}: OverviewDashboardProps) {
  const [hoveredCell, setHoveredCell] = useState<{ day: string; hour: number; count: number; suspicious: number } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const m = overview?.metrics;

  const handleExportCsv = async () => {
    setExporting(true);
    setExportError(null);
    try {
      await downloadAuthenticatedFile('/api/export/transactions.csv', 'trace-transactions.csv');
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Unable to export CSV.');
    } finally {
      setExporting(false);
    }
  };

  const heatmapGrid = useMemo(() => {
    const map = new Map<string, { count: number; suspicious: number }>();
    (overview?.heatmap ?? []).forEach((cell) => {
      map.set(`${cell.day}-${cell.hour}`, { count: cell.count, suspicious: cell.suspicious });
    });
    const maxCount = Math.max(1, ...(overview?.heatmap ?? []).map((c) => c.count));
    return { map, maxCount };
  }, [overview?.heatmap]);

  const modelChartData = useMemo(
    () =>
      (overview?.modelSummary ?? []).map((mod) => ({
        name: modelShortLabel(mod.modelId),
        f1: Number((mod.f1 * 100).toFixed(1)),
        prAuc: Number((mod.prAuc * 100).toFixed(1)),
        rocAuc: Number((mod.rocAuc * 100).toFixed(1)),
      })),
    [overview?.modelSummary],
  );

  if (!overview || !m) {
    return (
      <div className="space-y-6">
        <div className="h-24 rounded-xl bg-[#171526] border border-[#252238] animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="h-72 rounded-xl bg-[#171526] border border-[#252238] animate-pulse" />
          <div className="h-72 rounded-xl bg-[#171526] border border-[#252238] animate-pulse" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-12">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[26px] font-semibold tracking-[-0.02em] text-[#F0EFF8]">
            Intelligence Overview
          </h1>
          <p className="text-[13px] text-[#9292A8] mt-1">
            Dataset: {activeDatasetName ?? 'Core Simulated Ecosystem'} · Active scorer: {modelShortLabel(m.activeModelId)} · {formatCurrency(m.totalVolumeUsd, true)} total volume
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center p-1 rounded-lg bg-[#11121D] border border-[#252238]">
            {TIME_RANGES.map((tr) => (
              <button
                key={tr.label}
                onClick={() => onChangeTimeRange(tr.hours)}
                className={`px-3 py-1 text-[12px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  timeRangeHours === tr.hours
                    ? 'bg-[#1E1B30] text-[#F0EFF8]'
                    : 'text-[#9292A8] hover:text-[#F0EFF8]'
                }`}
              >
                {tr.label}
              </button>
            ))}
          </div>

          <button
            onClick={() => onToggleLive(!m.liveStreamActive)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#171526] hover:bg-[#1E1B30] border border-[#252238] text-[12px] font-medium text-[#F0EFF8] whitespace-nowrap shrink-0 cursor-pointer"
          >
            {m.liveStreamActive ? (
              <>
                <Pause className="w-3.5 h-3.5 text-[#00D5C0]" />
                Pause feed
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 text-[#9292A8]" />
                Resume feed
              </>
            )}
          </button>

          <button
            onClick={onInjectBurst}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#171526] hover:bg-[#1E1B30] border border-[#252238] text-[12px] font-medium text-[#F0EFF8] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Zap className="w-3.5 h-3.5 text-[#F49A45]" />
            Inject burst
          </button>

          <button
            onClick={handleExportCsv}
            disabled={exporting}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#171526] hover:bg-[#1E1B30] border border-[#252238] text-[12px] font-medium text-[#F0EFF8] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            <Download className="w-3.5 h-3.5 text-[#A855F7]" />
            {exporting ? 'Exporting...' : 'Export CSV'}
          </button>
        </div>
      </div>

      {exportError && (
        <div className="px-4 py-2.5 rounded-lg bg-[#FF5364]/10 border border-[#FF5364]/45 text-[12px] text-[#FF99A3]">
          {exportError}
        </div>
      )}

      {/* 6 Primary Metrics */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 border border-[#252238] rounded-xl bg-[#11121D] divide-y md:divide-y-0 md:divide-x divide-[#252238]">
        {[
          { label: 'Total transactions', value: m.totalTransactions.toLocaleString(), sub: formatCurrency(m.totalVolumeUsd, true) },
          { label: 'Monitored accounts', value: m.monitoredAccounts.toLocaleString(), sub: `${m.activeConnections} active links` },
          { label: 'Suspicious transfers', value: m.suspiciousTransactions.toLocaleString(), sub: formatCurrency(m.flaggedVolumeUsd, true), color: '#F49A45' },
          { label: 'High-risk accounts', value: m.highRiskAccounts.toLocaleString(), sub: 'score ≥ 58%', color: '#FF5364' },
          { label: 'Active investigations', value: String(m.openInvestigations), sub: 'open case queue', color: '#A855F7' },
          { label: 'Anomaly rate', value: `${m.networkAnomalyRate.toFixed(2)}%`, sub: `mean risk ${formatPct(m.averageRiskScore, 0)}`, color: '#00D5C0' },
        ].map((kpi) => (
          <div key={kpi.label} className="px-4 py-4">
            <div className="text-[12px] text-[#9292A8] mb-1">{kpi.label}</div>
            <div
              className="font-mono text-[22px] font-semibold tracking-tight tabular-nums leading-tight"
              style={{ color: kpi.color ?? '#F0EFF8' }}
            >
              {kpi.value}
            </div>
            <div className="text-[11px] text-[#6B6A82] mt-1 font-mono tabular-nums">{kpi.sub}</div>
          </div>
        ))}
      </div>

      {/* Row 1: Activity Over Time + Transaction Volume Heatmap */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        <div className="xl:col-span-7 trace-surface rounded-xl p-5 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-display text-[16px] font-semibold text-[#F0EFF8]">
                Financial network activity over time
              </h2>
              <p className="text-[12px] text-[#9292A8]">Transfer count (bars) and average risk score trend</p>
            </div>
          </div>
          <div className="h-[250px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={overview.activityTimeline} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid stroke="#201D33" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="label" stroke="#62627A" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis yAxisId="left" stroke="#62627A" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis yAxisId="right" orientation="right" stroke="#62627A" fontSize={11} tickLine={false} axisLine={false} domain={[0, 1]} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar yAxisId="left" dataKey="totalTx" name="Total Transfers" fill="#2A2648" radius={[4, 4, 0, 0]} />
                <Bar yAxisId="left" dataKey="suspiciousTx" name="Suspicious" fill="#FF5364" radius={[4, 4, 0, 0]} />
                <Line yAxisId="right" type="monotone" dataKey="avgRisk" name="Mean Risk" stroke="#00D5C0" strokeWidth={2} dot={{ r: 2.5 }} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="xl:col-span-5 trace-surface rounded-xl p-5 flex flex-col">
          <div className="flex items-start justify-between gap-2 mb-4">
            <div>
              <h2 className="font-display text-[16px] font-semibold text-[#F0EFF8]">Transaction volume heatmap</h2>
              <p className="text-[12px] text-[#9292A8]">UTC day × 3-hour slot density (red outline = flagged activity)</p>
            </div>
          </div>
          <div className="flex-1 flex flex-col justify-center">
            <div className="grid grid-cols-[36px_repeat(8,1fr)] gap-1.5 items-center text-[11px] font-mono text-[#7C7B96]">
              <div />
              {HOURS.map((h) => (
                <div key={h} className="text-center">{String(h).padStart(2, '0')}</div>
              ))}
              {DAYS.map((day) => (
                <React.Fragment key={day}>
                  <div className="text-left text-[#9292A8]">{day}</div>
                  {HOURS.map((hour) => {
                    const entry = heatmapGrid.map.get(`${day}-${hour}`) ?? { count: 0, suspicious: 0 };
                    const intensity = entry.count / heatmapGrid.maxCount;
                    const bg =
                      entry.count === 0
                        ? '#131120'
                        : entry.suspicious > 0
                          ? `rgba(244, 154, 69, ${0.22 + intensity * 0.65})`
                          : `rgba(168, 85, 247, ${0.18 + intensity * 0.68})`;
                    return (
                      <div
                        key={`${day}-${hour}`}
                        onMouseEnter={() => setHoveredCell({ day, hour, count: entry.count, suspicious: entry.suspicious })}
                        onMouseLeave={() => setHoveredCell(null)}
                        className="h-7 rounded-[4px] border transition-transform hover:scale-105"
                        style={{
                          backgroundColor: bg,
                          borderColor: entry.suspicious > 0 ? '#FF5364' : '#252238',
                        }}
                      />
                    );
                  })}
                </React.Fragment>
              ))}
            </div>
            <div className="mt-4 pt-3 border-t border-[#252238] flex items-center justify-between text-[12px] text-[#9292A8] h-7">
              {hoveredCell ? (
                <span className="font-mono tabular-nums text-[#F0EFF8]">
                  {hoveredCell.day} {String(hoveredCell.hour).padStart(2, '0')}:00–{String(hoveredCell.hour + 3).padStart(2, '0')}:00 · {hoveredCell.count} tx · {hoveredCell.suspicious} flagged
                </span>
              ) : (
                <span>Hover a cell to inspect slot volume</span>
              )}
              <span className="text-[11px] text-[#706F88]">Peak: {heatmapGrid.maxCount} tx</span>
            </div>
          </div>
        </div>
      </div>

      {/* Row 2: Risk Distribution + Anomaly Detection Timeline + Transaction Velocity */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="trace-surface rounded-xl p-5">
          <div className="mb-3">
            <h2 className="font-display text-[16px] font-semibold text-[#F0EFF8]">Risk distribution</h2>
            <p className="text-[12px] text-[#9292A8]">Account risk histogram (click bar to filter graph)</p>
          </div>
          <div className="h-[210px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={overview.riskDistribution} margin={{ top: 8, right: 6, left: -20, bottom: 0 }}>
                <CartesianGrid stroke="#201D33" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="bucket" stroke="#62627A" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis stroke="#62627A" fontSize={11} tickLine={false} axisLine={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar
                  dataKey="count"
                  name="Accounts"
                  radius={[4, 4, 0, 0]}
                  cursor="pointer"
                  onClick={(data) => {
                    const minVal = (data as { payload?: { min?: number } })?.payload?.min;
                    if (typeof minVal === 'number') onNavigate('network', { minRisk: minVal });
                  }}
                >
                  {overview.riskDistribution.map((entry, idx) => (
                    <Cell
                      key={entry.bucket}
                      fill={idx >= 4 ? '#FF5364' : idx === 3 ? '#F49A45' : idx === 2 ? '#A855F7' : '#00D5C0'}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="trace-surface rounded-xl p-5">
          <div className="mb-3">
            <h2 className="font-display text-[16px] font-semibold text-[#F0EFF8]">Anomaly detection timeline</h2>
            <p className="text-[12px] text-[#9292A8]">Flagged transactions detected per window</p>
          </div>
          <div className="h-[210px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={overview.activityTimeline} margin={{ top: 8, right: 6, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="ovAnomGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#FF5364" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#FF5364" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="#201D33" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="label" stroke="#62627A" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis stroke="#62627A" fontSize={11} tickLine={false} axisLine={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Area type="monotone" dataKey="suspiciousTx" name="Flagged Tx" stroke="#FF5364" strokeWidth={2} fill="url(#ovAnomGrad)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="trace-surface rounded-xl p-5">
          <div className="mb-3">
            <h2 className="font-display text-[16px] font-semibold text-[#F0EFF8]">Transaction velocity</h2>
            <p className="text-[12px] text-[#9292A8]">Relative burst rate against 1.65× alert threshold</p>
          </div>
          <div className="h-[210px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={overview.velocityTrend} margin={{ top: 8, right: 6, left: -20, bottom: 0 }}>
                <CartesianGrid stroke="#201D33" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="label" stroke="#62627A" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis stroke="#62627A" fontSize={11} tickLine={false} axisLine={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <ReferenceLine y={1.65} stroke="#F49A45" strokeDasharray="4 4" />
                <Line type="monotone" dataKey="velocity" name="Velocity Index" stroke="#A855F7" strokeWidth={2} dot={{ r: 2.5 }} />
                <Line type="monotone" dataKey="baseline" name="Baseline" stroke="#62627A" strokeWidth={1.2} strokeDasharray="3 3" dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Row 3: Connectivity Trends + Suspicious Community Distribution + Model Performance */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="trace-surface rounded-xl p-5">
          <div className="mb-3">
            <h2 className="font-display text-[16px] font-semibold text-[#F0EFF8]">Network connectivity trends</h2>
            <p className="text-[12px] text-[#9292A8]">Cumulative edge density (%) and mean degree</p>
          </div>
          <div className="h-[210px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={overview.connectivityTrend} margin={{ top: 8, right: 6, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="ovConnGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#00D5C0" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#00D5C0" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="#201D33" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="label" stroke="#62627A" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis stroke="#62627A" fontSize={11} tickLine={false} axisLine={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Area type="monotone" dataKey="avgDegree" name="Avg Degree" stroke="#00D5C0" strokeWidth={2} fill="url(#ovConnGrad)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="trace-surface rounded-xl p-5">
          <div className="mb-3">
            <h2 className="font-display text-[16px] font-semibold text-[#F0EFF8]">Suspicious community distribution</h2>
            <p className="text-[12px] text-[#9292A8]">Label-propagation clusters ranked by risk exposure</p>
          </div>
          <div className="h-[210px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={overview.communityDistribution} margin={{ top: 8, right: 6, left: -20, bottom: 0 }}>
                <CartesianGrid stroke="#201D33" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="community" stroke="#62627A" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis stroke="#62627A" fontSize={11} tickLine={false} axisLine={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar dataKey="accounts" name="Total Accounts" fill="#2A2648" radius={[4, 4, 0, 0]} />
                <Bar dataKey="suspiciousAccounts" name="Flagged Accounts" fill="#F49A45" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="trace-surface rounded-xl p-5">
          <div className="mb-3">
            <h2 className="font-display text-[16px] font-semibold text-[#F0EFF8]">Model detection performance</h2>
            <p className="text-[12px] text-[#9292A8]">Holdout F1 and PR-AUC (%) by model family</p>
          </div>
          <div className="h-[210px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={modelChartData} margin={{ top: 8, right: 6, left: -20, bottom: 0 }}>
                <CartesianGrid stroke="#201D33" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="name" stroke="#62627A" fontSize={10} tickLine={false} axisLine={false} />
                <YAxis stroke="#62627A" fontSize={11} tickLine={false} axisLine={false} domain={[0, 100]} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar dataKey="f1" name="F1 (%)" fill="#A855F7" radius={[4, 4, 0, 0]} />
                <Bar dataKey="prAuc" name="PR-AUC (%)" fill="#00D5C0" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
}
