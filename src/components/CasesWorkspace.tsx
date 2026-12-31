import React, { useCallback, useEffect, useState } from 'react';
import { ArrowUpRight, Download, Search, Send } from 'lucide-react';
import type { CaseStatus, InvestigationCase } from '../shared/types.ts';
import { api, downloadAuthenticatedFile } from '../lib/api.ts';
import { formatPct, formatShortDate, modelShortLabel, patternLabel, riskColor, riskLabel } from '../lib/format.ts';
import type { AppRoute } from './HomePage.tsx';

interface CasesWorkspaceProps {
  activeDatasetId?: string;
  initialCaseId?: string;
  onNavigate: (route: AppRoute, options?: { accountId?: string }) => void;
  onUpdated: () => void;
}

const STATUSES: CaseStatus[] = ['New', 'Under Review', 'Escalated', 'Resolved', 'Dismissed'];
const INVESTIGATORS = ['Unassigned', 'Dr. Elena Vance', 'Marcus Lindqvist', 'Priya Patel', 'Henrik Kowalski'];

export function CasesWorkspace({ activeDatasetId, initialCaseId, onNavigate, onUpdated }: CasesWorkspaceProps) {
  const [cases, setCases] = useState<InvestigationCase[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(initialCaseId || null);
  const [statusFilter, setStatusFilter] = useState('all');
  const [riskFilter, setRiskFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [noteText, setNoteText] = useState('');
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);

  const loadCases = useCallback(async () => {
    const res = await api.getCases({
      status: statusFilter,
      risk: riskFilter,
      q: search.trim() || undefined,
    });
    setCases(res.cases);
    if (!selectedId && res.cases.length > 0) {
      setSelectedId(initialCaseId || res.cases[0].id);
    }
  }, [activeDatasetId, statusFilter, riskFilter, search, selectedId, initialCaseId]);

  useEffect(() => {
    loadCases();
  }, [loadCases]);

  useEffect(() => {
    if (initialCaseId) setSelectedId(initialCaseId);
  }, [initialCaseId]);

  const selected = cases.find((c) => c.id === selectedId) ?? cases[0] ?? null;

  const patchSelected = async (body: { status?: CaseStatus; assignedInvestigator?: string; note?: string }) => {
    if (!selected) return;
    setSaving(true);
    try {
      const res = await api.updateCase(selected.id, body);
      setCases((prev) => prev.map((c) => (c.id === selected.id ? res.caseItem : c)));
      if (body.note) setNoteText('');
      onUpdated();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5 pb-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[26px] font-semibold tracking-[-0.02em] text-[#F0EFF8]">
            Case Investigation Workspace
          </h1>
          <p className="text-[13px] text-[#9292A8] mt-1">
            Human-led triage, evidence review, investigator assignment, and immutable audit history. Final determinations rest with human analysts.
          </p>
        </div>
        <button
          onClick={async () => {
            setExporting(true);
            try {
              await downloadAuthenticatedFile('/api/cases/export', 'trace-cases.csv');
            } finally {
              setExporting(false);
            }
          }}
          disabled={exporting}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#171526] hover:bg-[#1E1B30] border border-[#252238] text-[12px] font-medium text-[#F0EFF8] whitespace-nowrap cursor-pointer disabled:opacity-50"
        >
          <Download className="w-3.5 h-3.5 text-[#A855F7]" />
          {exporting ? 'Exporting...' : 'Export Cases CSV'}
        </button>
      </div>

      {/* Filters */}
      <div className="trace-panel rounded-xl p-3.5 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px] max-w-[300px]">
          <Search className="w-3.5 h-3.5 text-[#706F88] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search case ID, account, analyst..."
            className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#090A12] border border-[#252238] text-[13px] text-[#F0EFF8] placeholder:text-[#62627A] focus:outline-none focus:border-[#A855F7]"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-1.5 rounded-lg bg-[#090A12] border border-[#252238] text-[13px] text-[#F0EFF8]"
        >
          <option value="all">All statuses</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
        <select
          value={riskFilter}
          onChange={(e) => setRiskFilter(e.target.value)}
          className="px-3 py-1.5 rounded-lg bg-[#090A12] border border-[#252238] text-[13px] text-[#F0EFF8]"
        >
          <option value="all">All risk levels</option>
          <option value="critical">Critical</option>
          <option value="high">High</option>
          <option value="elevated">Elevated</option>
          <option value="low">Nominal</option>
        </select>
        <span className="text-[12px] text-[#9292A8] ml-auto font-mono tabular-nums">
          {cases.length} cases
        </span>
      </div>

      {/* Master-Detail Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-4 trace-surface rounded-xl divide-y divide-[#252238] overflow-hidden">
          {cases.length === 0 && (
            <div className="p-8 text-center text-[13px] text-[#9292A8]">
              No investigation cases match the active filters.
            </div>
          )}
          {cases.map((c) => {
            const active = selected?.id === c.id;
            return (
              <button
                key={c.id}
                onClick={() => setSelectedId(c.id)}
                className={`w-full p-4 text-left transition-colors cursor-pointer ${
                  active ? 'bg-[#1E1B30]' : 'hover:bg-[#1E1B30]/50'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[12px]">
                  <span className="font-mono text-[#A855F7]">{c.id}</span>
                  <span className="font-mono tabular-nums" style={{ color: riskColor(c.riskClassification) }}>
                    {riskLabel(c.riskClassification)} · {formatPct(c.riskScore, 0)}
                  </span>
                </div>
                <div className="text-[14px] font-medium text-[#F0EFF8] mt-1 line-clamp-2">{c.title}</div>
                <div className="text-[12px] text-[#9292A8] mt-1.5">
                  {c.status} · {c.assignedInvestigator}
                </div>
              </button>
            );
          })}
        </div>

        {selected && (
          <div className="xl:col-span-8 trace-surface rounded-xl p-6 space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-[#252238]">
              <div>
                <div className="text-[12px] font-mono text-[#9292A8]">
                  {selected.id} · {patternLabel(selected.patternType)} · {modelShortLabel(selected.detectionModel)} · {selected.source}
                </div>
                <h2 className="font-display text-[22px] font-semibold text-[#F0EFF8] mt-1">{selected.title}</h2>
                <div className="text-[12px] text-[#706F88] mt-1">
                  Detected {formatShortDate(selected.detectionTimestamp)} · Risk {formatPct(selected.riskScore, 1)} (±{formatPct(selected.uncertainty, 1)})
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <select
                  value={selected.status}
                  disabled={saving}
                  onChange={(e) => patchSelected({ status: e.target.value as CaseStatus })}
                  className="px-3 py-1.5 rounded-lg bg-[#11121D] border border-[#34304E] text-[13px] text-[#F0EFF8]"
                >
                  {STATUSES.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
                <select
                  value={selected.assignedInvestigator}
                  disabled={saving}
                  onChange={(e) => patchSelected({ assignedInvestigator: e.target.value })}
                  className="px-3 py-1.5 rounded-lg bg-[#11121D] border border-[#34304E] text-[13px] text-[#F0EFF8]"
                >
                  {INVESTIGATORS.map((inv) => (
                    <option key={inv} value={inv}>{inv}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* Associated Accounts & Supporting Evidence */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <h3 className="text-[13px] font-medium text-[#9292A8] mb-2.5">
                  Associated accounts ({selected.associatedAccounts.length})
                </h3>
                <div className="space-y-1.5">
                  {selected.associatedAccounts.map((accId) => (
                    <div
                      key={accId}
                      className="flex items-center justify-between px-3 py-2 rounded-lg bg-[#11121D] border border-[#252238] text-[12px]"
                    >
                      <span className="font-mono text-[#F0EFF8]">{accId}</span>
                      <div className="flex items-center gap-3">
                        <button
                          onClick={() => onNavigate('network', { accountId: accId })}
                          className="text-[#00D5C0] hover:underline cursor-pointer"
                        >
                          Graph
                        </button>
                        <button
                          onClick={() => onNavigate('explain', { accountId: accId })}
                          className="inline-flex items-center gap-0.5 text-[#A855F7] hover:underline cursor-pointer"
                        >
                          XAI
                          <ArrowUpRight className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h3 className="text-[13px] font-medium text-[#9292A8] mb-2.5">Supporting evidence</h3>
                <ul className="space-y-2 text-[13px] text-[#B3B1C8]">
                  {selected.supportingEvidence.map((ev, i) => (
                    <li key={i} className="pb-2 border-b border-[#201D33] last:border-b-0">
                      {ev}
                    </li>
                  ))}
                </ul>
                {selected.transactionIds.length > 0 && (
                  <p className="text-[11px] font-mono text-[#706F88] mt-3 break-all">
                    Linked transfers: {selected.transactionIds.join(', ')}
                  </p>
                )}
              </div>
            </div>

            {/* Investigator Notes */}
            <div className="pt-4 border-t border-[#252238] space-y-3">
              <h3 className="text-[13px] font-medium text-[#9292A8]">Investigator notes</h3>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (noteText.trim()) patchSelected({ note: noteText.trim() });
                }}
                className="flex gap-2"
              >
                <input
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  placeholder="Record verification findings, outreach status, or escalation rationale..."
                  className="flex-1 px-3 py-2 rounded-lg bg-[#090A12] border border-[#252238] text-[13px] text-[#F0EFF8] placeholder:text-[#62627A] focus:outline-none focus:border-[#A855F7]"
                />
                <button
                  type="submit"
                  disabled={saving || !noteText.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#A855F7] hover:bg-[#9333EA] text-[#F0EFF8] text-[13px] font-medium cursor-pointer disabled:opacity-50 shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                  Add note
                </button>
              </form>

              <div className="space-y-2">
                {selected.notes.length === 0 && (
                  <p className="text-[12px] text-[#706F88]">No analyst notes recorded yet.</p>
                )}
                {selected.notes.map((n) => (
                  <div key={n.id} className="p-3 rounded-lg bg-[#11121D] border border-[#252238]">
                    <div className="text-[12px] text-[#9292A8] mb-1">
                      <span className="text-[#F0EFF8] font-medium">{n.author}</span> · {n.role} · {formatShortDate(n.createdAt)}
                    </div>
                    <p className="text-[13px] text-[#D8D6EB] leading-relaxed">{n.text}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Case History */}
            <div className="pt-4 border-t border-[#252238]">
              <h3 className="text-[13px] font-medium text-[#9292A8] mb-2">Case audit history</h3>
              <div className="divide-y divide-[#201D33]">
                {selected.history.map((h) => (
                  <div key={h.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-[12px]">
                    <div>
                      <span className="text-[#F0EFF8]">{h.actor}</span>
                      <span className="text-[#706F88]"> · {h.action} · </span>
                      <span className="text-[#B3B1C8]">{h.detail}</span>
                    </div>
                    <span className="font-mono text-[#706F88]">{formatShortDate(h.timestamp)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
