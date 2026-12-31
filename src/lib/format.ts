import type { ModelId, PatternType, RiskLevel } from '../shared/types.ts';

export function formatCurrency(value: number, compact = false): string {
  if (!Number.isFinite(value)) return '$0';
  if (compact) {
    if (Math.abs(value) >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
    if (Math.abs(value) >= 1_000) return `$${(value / 1_000).toFixed(1)}K`;
  }
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: value >= 1000 ? 0 : 2,
  }).format(value);
}

export function formatPct(value: number, digits = 1): string {
  if (!Number.isFinite(value)) return '—';
  return `${(value * 100).toFixed(digits)}%`;
}

export function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - Date.parse(iso);
  if (!Number.isFinite(diffMs) || diffMs < 0) return 'just now';
  const sec = Math.floor(diffMs / 1000);
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 48) return `${hr}h ago`;
  return `${Math.floor(hr / 24)}d ago`;
}

export function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function riskColor(level: RiskLevel | number): string {
  if (typeof level === 'number') {
    if (level >= 0.78) return '#FF5364';
    if (level >= 0.58) return '#F49A45';
    if (level >= 0.36) return '#A855F7';
    return '#00D5C0';
  }
  switch (level) {
    case 'critical':
      return '#FF5364';
    case 'high':
      return '#F49A45';
    case 'elevated':
      return '#A855F7';
    default:
      return '#00D5C0';
  }
}

export function riskLabel(level: RiskLevel): string {
  switch (level) {
    case 'critical':
      return 'Critical';
    case 'high':
      return 'High';
    case 'elevated':
      return 'Elevated';
    default:
      return 'Nominal';
  }
}

export function patternLabel(pattern: PatternType): string {
  switch (pattern) {
    case 'circular_flow':
      return 'Circular flow';
    case 'fan_in':
      return 'Fan-in aggregation';
    case 'layered_chain':
      return 'Layered chain';
    case 'rapid_passthrough':
      return 'Rapid pass-through';
    case 'concentration_shift':
      return 'Concentration shift';
    default:
      return 'Nominal activity';
  }
}

export function modelShortLabel(id: ModelId): string {
  switch (id) {
    case 'rule_based':
      return 'Rule-Based';
    case 'isolation_forest':
      return 'Isolation Forest';
    case 'xgboost':
      return 'XGBoost-style';
    case 'static_gcn':
      return 'Static GCN';
    case 'temporal_gnn':
      return 'Temporal GNN';
  }
}

export function csvSafeDownload(filename: string, headers: string[], rows: Array<Array<string | number | boolean>>) {
  const esc = (v: string | number | boolean) => {
    const s = String(v);
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const csv = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
