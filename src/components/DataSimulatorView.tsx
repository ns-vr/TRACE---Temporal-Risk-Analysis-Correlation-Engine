import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Papa from 'papaparse';
import {
  CheckCircle2,
  Download,
  Eye,
  FileJson,
  FileSpreadsheet,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  AuditLogEntry,
  DatasetPreviewPayload,
  DatasetRecord,
  SimulatorConfig,
  TransactionType,
} from '../shared/types.ts';
import { api, downloadAuthenticatedFile } from '../lib/api.ts';
import { formatCurrency, formatPct, formatShortDate } from '../lib/format.ts';

interface DataSimulatorViewProps {
  initialConfig: SimulatorConfig | null;
  activeDatasetId?: string;
  onDataChanged: () => void;
}

type UploadRecord = {
  source: string;
  target: string;
  amount: number;
  timestamp?: string;
  txType: TransactionType;
  currency: string;
  isSuspicious?: boolean;
};

const ALLOWED_TYPES: TransactionType[] = [
  'wire',
  'ach',
  'swift',
  'internal',
  'crypto_bridge',
  'trade_settlement',
];

const SAMPLE_CSV = `source,target,amount,timestamp,txType,currency
EXT-101,EXT-202,42000,2026-12-28T09:15:00Z,swift,USD
EXT-202,EXT-303,40100,2026-12-28T10:05:00Z,crypto_bridge,USD
EXT-303,EXT-101,38900,2026-12-28T10:55:00Z,wire,USD
EXT-401,EXT-500,9450,2026-12-29T13:10:00Z,ach,USD
EXT-402,EXT-500,9620,2026-12-29T13:28:00Z,ach,USD
EXT-403,EXT-500,9380,2026-12-29T13:45:00Z,ach,USD
EXT-404,EXT-500,9710,2026-12-29T14:02:00Z,ach,USD`;

const SAMPLE_JSON = JSON.stringify(
  {
    transactions: [
      { source: 'CORP-A1', target: 'SHELL-B2', amount: 85000, timestamp: '2026-12-28T08:12:00Z', txType: 'swift', currency: 'USD', isSuspicious: true },
      { source: 'SHELL-B2', target: 'SHELL-C3', amount: 82400, timestamp: '2026-12-28T08:48:00Z', txType: 'crypto_bridge', currency: 'USD', isSuspicious: true },
      { source: 'SHELL-C3', target: 'CORP-A1', amount: 79900, timestamp: '2026-12-28T09:30:00Z', txType: 'wire', currency: 'USD', isSuspicious: true },
      { source: 'RETAIL-01', target: 'MERCH-99', amount: 1420, timestamp: '2026-12-28T11:20:00Z', txType: 'ach', currency: 'USD', isSuspicious: false },
      { source: 'RETAIL-02', target: 'MERCH-99', amount: 2650, timestamp: '2026-12-28T12:05:00Z', txType: 'ach', currency: 'USD', isSuspicious: false },
      { source: 'RETAIL-03', target: 'MERCH-88', amount: 4800, timestamp: '2026-12-29T09:10:00Z', txType: 'trade_settlement', currency: 'USD', isSuspicious: false },
      { source: 'MULE-10', target: 'HUB-77', amount: 9600, timestamp: '2026-12-29T14:02:00Z', txType: 'ach', currency: 'USD', isSuspicious: true },
      { source: 'MULE-11', target: 'HUB-77', amount: 9750, timestamp: '2026-12-29T14:18:00Z', txType: 'ach', currency: 'USD', isSuspicious: true },
    ],
  },
  null,
  2,
);

function normalizeTxType(raw: unknown): TransactionType {
  const lower = String(raw ?? '').trim().toLowerCase();
  return ALLOWED_TYPES.includes(lower as TransactionType) ? (lower as TransactionType) : 'wire';
}

function parseBoolOptional(raw: unknown): boolean | undefined {
  if (typeof raw === 'boolean') return raw;
  const str = String(raw ?? '').trim().toLowerCase();
  if (str === 'true' || str === '1' || str === 'yes') return true;
  if (str === 'false' || str === '0' || str === 'no') return false;
  return undefined;
}

export function DataSimulatorView({
  initialConfig,
  activeDatasetId,
  onDataChanged,
}: DataSimulatorViewProps) {
  const [config, setConfig] = useState<SimulatorConfig>(
    initialConfig ?? {
      seed: 4207,
      accountCount: 96,
      institutionCount: 6,
      density: 3,
      volumeScale: 1.0,
      distributionShift: false,
      scenarios: {
        circular_flow: true,
        fan_in: true,
        layered_chain: true,
        rapid_passthrough: true,
        concentration_shift: true,
      },
    },
  );
  const [generating, setGenerating] = useState(false);
  const [simMessage, setSimMessage] = useState<string | null>(null);

  // Dataset library state
  const [datasets, setDatasets] = useState<DatasetRecord[]>([]);
  const [currentActiveId, setCurrentActiveId] = useState<string>(activeDatasetId ?? 'DS-SIM-DEFAULT');
  const [datasetBusyId, setDatasetBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [previewData, setPreviewData] = useState<DatasetPreviewPayload | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [libraryNotice, setLibraryNotice] = useState<string | null>(null);
  const [libraryError, setLibraryError] = useState<string | null>(null);

  // Upload pipeline state (CSV & JSON)
  const [uploadFormat, setUploadFormat] = useState<'csv' | 'json'>('csv');
  const [datasetName, setDatasetName] = useState('');
  const [datasetDesc, setDatasetDesc] = useState('');
  const [activateOnUpload, setActivateOnUpload] = useState(true);
  const [rawRows, setRawRows] = useState<Array<Record<string, unknown>>>([]);
  const [headers, setHeaders] = useState<string[]>([]);
  const [mapping, setMapping] = useState({
    source: '',
    target: '',
    amount: '',
    timestamp: '',
    txType: '',
    currency: '',
    isSuspicious: '',
  });
  const [uploading, setUploading] = useState(false);
  const [uploadMessage, setUploadMessage] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);

  useEffect(() => {
    if (initialConfig) setConfig(initialConfig);
  }, [initialConfig]);

  useEffect(() => {
    if (activeDatasetId) setCurrentActiveId(activeDatasetId);
  }, [activeDatasetId]);

  const loadLibrary = useCallback(async () => {
    try {
      const res = await api.listDatasets();
      setDatasets(res.datasets);
      setCurrentActiveId(res.activeDatasetId);
    } catch {
      // handled by auth handler if 401
    }
  }, []);

  const loadAudit = useCallback(() => {
    api.getAuditLogs().then((res) => setAuditLogs(res.logs)).catch(() => {});
  }, []);

  useEffect(() => {
    loadLibrary();
    loadAudit();
  }, [loadLibrary, loadAudit]);

  const autoMapHeaders = (cols: string[]) => {
    const findCol = (candidates: string[]) =>
      cols.find((c) => candidates.some((k) => c.toLowerCase().includes(k))) ?? '';

    setMapping({
      source: findCol(['source', 'from', 'sender', 'src']),
      target: findCol(['target', 'to', 'receiver', 'dst', 'dest']),
      amount: findCol(['amount', 'value', 'sum', 'amt']),
      timestamp: findCol(['time', 'date', 'ts']),
      txType: findCol(['type', 'rail', 'channel']),
      currency: findCol(['curr', 'ccy']),
      isSuspicious: findCol(['suspicious', 'label', 'fraud', 'flag']),
    });
  };

  const parseCsvText = (text: string, suggestedName?: string) => {
    setUploadFormat('csv');
    setUploadError(null);
    setUploadMessage(null);
    const parsed = Papa.parse<Record<string, string>>(text, {
      header: true,
      skipEmptyLines: true,
    });
    if (parsed.errors.length > 0 && parsed.data.length === 0) {
      setUploadError(`Could not parse CSV: ${parsed.errors[0].message}`);
      return;
    }
    const cols = parsed.meta.fields ?? [];
    setHeaders(cols);
    setRawRows(parsed.data.slice(0, 1000));
    autoMapHeaders(cols);
    if (suggestedName) setDatasetName(suggestedName);
  };

  const parseJsonText = (text: string, suggestedName?: string) => {
    setUploadFormat('json');
    setUploadError(null);
    setUploadMessage(null);
    try {
      const parsed = JSON.parse(text) as unknown;
      let items: unknown[] | null = null;
      if (Array.isArray(parsed)) {
        items = parsed;
      } else if (parsed && typeof parsed === 'object') {
        const obj = parsed as Record<string, unknown>;
        if (Array.isArray(obj.transactions)) items = obj.transactions;
        else if (Array.isArray(obj.records)) items = obj.records;
        else if (Array.isArray(obj.data)) items = obj.data;
      }
      if (!items || items.length === 0) {
        setUploadError('JSON must be a non-empty array or contain a "transactions", "records", or "data" array.');
        return;
      }
      const objects = items
        .filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === 'object' && !Array.isArray(x))
        .slice(0, 1000);
      if (objects.length === 0) {
        setUploadError('JSON array must contain transaction objects.');
        return;
      }
      const cols = Array.from(new Set(objects.flatMap((o) => Object.keys(o))));
      setHeaders(cols);
      setRawRows(objects);
      autoMapHeaders(cols);
      if (suggestedName) setDatasetName(suggestedName);
    } catch (err) {
      setUploadError(err instanceof Error ? `Invalid JSON: ${err.message}` : 'Could not parse JSON file.');
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 4_000_000) {
      setUploadError('File exceeds 4 MB limit.');
      return;
    }
    const baseName = file.name.replace(/\.(csv|json)$/i, '').replace(/[_-]+/g, ' ').trim();
    const isJson = file.name.toLowerCase().endsWith('.json') || file.type === 'application/json';
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result ?? '');
      if (isJson) parseJsonText(content, baseName);
      else parseCsvText(content, baseName);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const validMappedRecords: UploadRecord[] = useMemo(() => {
    return rawRows
      .map((row) => {
        const source = String(row[mapping.source] ?? '').trim();
        const target = String(row[mapping.target] ?? '').trim();
        const amount = Number(String(row[mapping.amount] ?? '').replace(/[,$\s]/g, ''));
        const tsVal = mapping.timestamp ? String(row[mapping.timestamp] ?? '').trim() : '';
        const currVal = mapping.currency ? String(row[mapping.currency] ?? '').trim() : '';
        const suspVal = mapping.isSuspicious ? parseBoolOptional(row[mapping.isSuspicious]) : undefined;
        return {
          source,
          target,
          amount,
          timestamp: tsVal || undefined,
          txType: normalizeTxType(mapping.txType ? row[mapping.txType] : 'wire'),
          currency: currVal || 'USD',
          ...(suspVal !== undefined ? { isSuspicious: suspVal } : {}),
        };
      })
      .filter((r) => r.source && r.target && r.source !== r.target && Number.isFinite(r.amount) && r.amount > 0);
  }, [rawRows, mapping]);

  const invalidCount = Math.max(0, rawRows.length - validMappedRecords.length);

  const handleUploadDataset = async () => {
    if (validMappedRecords.length === 0) {
      setUploadError('No valid records match the selected column mapping.');
      return;
    }
    const finalName = datasetName.trim() || `Uploaded ${uploadFormat.toUpperCase()} (${new Date().toISOString().slice(0, 10)})`;
    setUploading(true);
    setUploadError(null);
    setUploadMessage(null);
    try {
      const res = await api.uploadDataset({
        name: finalName,
        description: datasetDesc.trim() || `${validMappedRecords.length} validated ${uploadFormat.toUpperCase()} transfers`,
        format: uploadFormat,
        activate: activateOnUpload,
        records: validMappedRecords,
      });
      setDatasets(res.datasets);
      setCurrentActiveId(res.activeDatasetId);
      setUploadMessage(
        `Saved "${res.dataset.name}" (${res.ingestedCount} transfers, ${res.newAccounts} accounts, ${res.flaggedCount} flagged, ${res.createdCases.length} candidate case${res.createdCases.length === 1 ? '' : 's'}).`,
      );
      setRawRows([]);
      setHeaders([]);
      setDatasetName('');
      setDatasetDesc('');
      onDataChanged();
      loadAudit();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Dataset upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleActivate = async (ds: DatasetRecord) => {
    setDatasetBusyId(ds.id);
    setLibraryError(null);
    setLibraryNotice(null);
    try {
      const res = await api.activateDataset(ds.id);
      setCurrentActiveId(res.activeDatasetId);
      setLibraryNotice(`Active dataset switched to "${ds.name}". All dashboard modules refreshed.`);
      onDataChanged();
      loadAudit();
    } catch (err) {
      setLibraryError(err instanceof Error ? err.message : 'Activation failed.');
    } finally {
      setDatasetBusyId(null);
    }
  };

  const handlePreview = async (ds: DatasetRecord) => {
    setPreviewLoading(true);
    setLibraryError(null);
    try {
      const data = await api.previewDataset(ds.id);
      setPreviewData(data);
    } catch (err) {
      setLibraryError(err instanceof Error ? err.message : 'Preview failed.');
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleExportDataset = async (ds: DatasetRecord, format: 'csv' | 'json') => {
    setLibraryError(null);
    try {
      const slug = ds.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || ds.id;
      await downloadAuthenticatedFile(
        `/api/datasets/${encodeURIComponent(ds.id)}/export?format=${format}`,
        `${slug}.${format}`,
      );
    } catch (err) {
      setLibraryError(err instanceof Error ? err.message : 'Export failed.');
    }
  };

  const handleDelete = async (ds: DatasetRecord) => {
    setDatasetBusyId(ds.id);
    setLibraryError(null);
    setLibraryNotice(null);
    try {
      const res = await api.deleteDataset(ds.id);
      setDatasets(res.datasets);
      setCurrentActiveId(res.activeDatasetId);
      setConfirmDeleteId(null);
      if (previewData?.dataset.id === ds.id) setPreviewData(null);
      setLibraryNotice(`Deleted dataset "${ds.name}".`);
      onDataChanged();
      loadAudit();
    } catch (err) {
      setLibraryError(err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setDatasetBusyId(null);
    }
  };

  const handleGenerate = async () => {
    setGenerating(true);
    setSimMessage(null);
    try {
      const res = await api.generateEcosystem(config);
      setDatasets(res.datasets);
      setCurrentActiveId(res.activeDatasetId);
      setSimMessage(
        `Generated ${res.metrics.monitoredAccounts} accounts and ${res.metrics.totalTransactions} transfers (seed ${config.seed}) and retrained all 5 models.`,
      );
      onDataChanged();
      loadAudit();
    } catch (err) {
      setSimMessage(err instanceof Error ? err.message : 'Generation failed.');
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="space-y-6 pb-12">
      <div>
        <h1 className="font-display text-[26px] font-semibold tracking-[-0.02em] text-[#F0EFF8]">
          Datasets &amp; Ecosystem Simulator
        </h1>
        <p className="text-[13px] text-[#9292A8] mt-1">
          Upload, validate, preview, switch, export, or delete CSV/JSON datasets — or generate controlled synthetic networks with ground-truth labels
        </p>
      </div>

      {/* Managed Dataset Library */}
      <div className="trace-surface rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-[18px] font-semibold text-[#F0EFF8]">
              Managed dataset library ({datasets.length})
            </h2>
            <p className="text-[12px] text-[#9292A8]">
              Switch the active dataset here or from the top bar selector to re-run analytics across all TRACE modules
            </p>
          </div>
          <button
            onClick={loadLibrary}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#11121D] hover:bg-[#1E1B30] border border-[#252238] text-[12px] text-[#D8D6EB] cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>

        {libraryError && (
          <div className="p-3 rounded-lg bg-[#FF5364]/10 border border-[#FF5364]/45 text-[12px] text-[#FF99A3]">
            {libraryError}
          </div>
        )}
        {libraryNotice && (
          <div className="p-3 rounded-lg bg-[#00D5C0]/10 border border-[#00D5C0]/40 text-[12px] text-[#9EF5EA] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#00D5C0] shrink-0" />
            <span>{libraryNotice}</span>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-[12px] tabular-nums">
            <thead>
              <tr className="text-[#9292A8] border-b border-[#252238] text-left">
                <th className="py-2 pr-3 font-medium">Dataset</th>
                <th className="py-2 px-2 font-medium">Format</th>
                <th className="py-2 px-2 font-medium text-right">Rows</th>
                <th className="py-2 px-2 font-medium text-right">Accounts</th>
                <th className="py-2 px-2 font-medium text-right">Volume</th>
                <th className="py-2 px-2 font-medium">Labels</th>
                <th className="py-2 px-2 font-medium">Created</th>
                <th className="py-2 pl-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#201D33]">
              {datasets.map((ds) => {
                const isActive = ds.id === currentActiveId;
                const isBusy = datasetBusyId === ds.id;
                const isConfirming = confirmDeleteId === ds.id;
                return (
                  <tr key={ds.id} className={isActive ? 'bg-[#1E1B30]/60' : 'hover:bg-[#1E1B30]/35'}>
                    <td className="py-3 pr-3">
                      <div className="font-medium text-[#F0EFF8] flex items-center gap-2">
                        <span>{ds.name}</span>
                        {isActive && <span className="text-[11px] font-mono text-[#00D5C0]">· Active</span>}
                      </div>
                      <div className="text-[11px] text-[#706F88] truncate max-w-[300px]">
                        {ds.id} · {ds.description}
                      </div>
                    </td>
                    <td className="py-3 px-2 font-mono uppercase text-[#B3B1C8]">{ds.format}</td>
                    <td className="py-3 px-2 text-right font-mono text-[#F0EFF8]">{ds.transactionCount.toLocaleString()}</td>
                    <td className="py-3 px-2 text-right font-mono text-[#F0EFF8]">{ds.accountCount.toLocaleString()}</td>
                    <td className="py-3 px-2 text-right font-mono text-[#00D5C0]">{formatCurrency(ds.totalVolumeUsd, true)}</td>
                    <td className="py-3 px-2 text-[#9292A8]">
                      {ds.hasGroundTruthLabels ? 'Ground truth' : 'Proxy scored'}
                    </td>
                    <td className="py-3 px-2 font-mono text-[#706F88] whitespace-nowrap">
                      {formatShortDate(ds.createdAt)}
                    </td>
                    <td className="py-3 pl-3">
                      <div className="flex items-center justify-end gap-1.5 flex-wrap">
                        {!isActive && (
                          <button
                            onClick={() => handleActivate(ds)}
                            disabled={isBusy}
                            className="px-2.5 py-1 rounded-md bg-[#A855F7] hover:bg-[#9333EA] text-[#F0EFF8] font-medium cursor-pointer disabled:opacity-50"
                          >
                            {isBusy ? 'Switching...' : 'Activate'}
                          </button>
                        )}
                        <button
                          onClick={() => handlePreview(ds)}
                          className="p-1.5 rounded-md bg-[#11121D] hover:bg-[#1E1B30] border border-[#252238] text-[#D8D6EB] cursor-pointer"
                          title="Preview dataset rows"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleExportDataset(ds, 'csv')}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#11121D] hover:bg-[#1E1B30] border border-[#252238] text-[#D8D6EB] cursor-pointer"
                          title="Export as CSV"
                        >
                          <Download className="w-3 h-3 text-[#00D5C0]" />
                          CSV
                        </button>
                        <button
                          onClick={() => handleExportDataset(ds, 'json')}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#11121D] hover:bg-[#1E1B30] border border-[#252238] text-[#D8D6EB] cursor-pointer"
                          title="Export as JSON"
                        >
                          <Download className="w-3 h-3 text-[#A855F7]" />
                          JSON
                        </button>
                        {!ds.isDefault && (
                          isConfirming ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                onClick={() => handleDelete(ds)}
                                disabled={isBusy}
                                className="px-2 py-1 rounded-md bg-[#FF5364] text-[#090A12] font-semibold cursor-pointer"
                              >
                                Confirm
                              </button>
                              <button
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-1.5 py-1 text-[#9292A8] hover:text-[#F0EFF8] cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              onClick={() => setConfirmDeleteId(ds.id)}
                              className="p-1.5 rounded-md bg-[#11121D] hover:bg-[#FF5364]/15 border border-[#252238] text-[#FF8C97] cursor-pointer"
                              title="Delete dataset"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Dataset Preview Panel */}
      {(previewLoading || previewData) && (
        <div className="trace-surface rounded-xl p-5 space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h3 className="font-display text-[17px] font-semibold text-[#F0EFF8]">
                {previewLoading ? 'Loading dataset preview...' : `Preview: ${previewData?.dataset.name}`}
              </h3>
              {previewData && (
                <p className="text-[12px] text-[#9292A8] mt-0.5">
                  Showing sample accounts &amp; transfers · {previewData.dataset.transactionCount} total rows · {previewData.dataset.accountCount} accounts · {previewData.dataset.format.toUpperCase()}
                </p>
              )}
            </div>
            <button
              onClick={() => setPreviewData(null)}
              className="p-1 text-[#9292A8] hover:text-[#F0EFF8] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {!previewLoading && previewData && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div>
                <div className="text-[12px] font-medium text-[#9292A8] mb-2">Sample accounts</div>
                <div className="overflow-x-auto border border-[#252238] rounded-lg">
                  <table className="w-full text-[11px] font-mono tabular-nums">
                    <thead className="bg-[#11121D] text-[#9292A8]">
                      <tr>
                        <th className="py-1.5 px-2.5 text-left">ID</th>
                        <th className="py-1.5 px-2.5 text-left">Type</th>
                        <th className="py-1.5 px-2.5 text-right">Volume</th>
                        <th className="py-1.5 px-2.5 text-right">Risk</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#201D33]">
                      {previewData.sampleAccounts.slice(0, 8).map((a) => (
                        <tr key={a.id}>
                          <td className="py-1.5 px-2.5 text-[#F0EFF8]">{a.id}</td>
                          <td className="py-1.5 px-2.5 text-[#9292A8]">{a.accountType}</td>
                          <td className="py-1.5 px-2.5 text-right text-[#D8D6EB]">{formatCurrency(a.inVolume + a.outVolume, true)}</td>
                          <td className="py-1.5 px-2.5 text-right text-[#F49A45]">{formatPct(a.riskScore, 0)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
              <div>
                <div className="text-[12px] font-medium text-[#9292A8] mb-2">Sample transactions</div>
                <div className="overflow-x-auto border border-[#252238] rounded-lg">
                  <table className="w-full text-[11px] font-mono tabular-nums">
                    <thead className="bg-[#11121D] text-[#9292A8]">
                      <tr>
                        <th className="py-1.5 px-2.5 text-left">Source</th>
                        <th className="py-1.5 px-2.5 text-left">Target</th>
                        <th className="py-1.5 px-2.5 text-right">Amount</th>
                        <th className="py-1.5 px-2.5 text-left">Type</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#201D33]">
                      {previewData.sampleTransactions.slice(0, 8).map((tx) => (
                        <tr key={tx.id}>
                          <td className="py-1.5 px-2.5 text-[#F0EFF8]">{tx.source}</td>
                          <td className="py-1.5 px-2.5 text-[#F0EFF8]">{tx.target}</td>
                          <td className="py-1.5 px-2.5 text-right text-[#00D5C0]">{formatCurrency(tx.amount)}</td>
                          <td className="py-1.5 px-2.5 text-[#9292A8]">{tx.txType}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Upload + Simulator Split */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* CSV & JSON Upload Pipeline */}
        <div className="xl:col-span-6 trace-surface rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-[18px] font-semibold text-[#F0EFF8]">
                Upload CSV or JSON dataset
              </h2>
              <p className="text-[12px] text-[#9292A8] mt-0.5">
                Validate schema, map fields, preview rows, score anomalies, and register as a switchable dataset
              </p>
            </div>
            <div className="flex items-center gap-3 text-[12px]">
              <button
                onClick={() => parseCsvText(SAMPLE_CSV, 'Sample AML Ring (CSV)')}
                className="inline-flex items-center gap-1 text-[#00D5C0] hover:underline whitespace-nowrap cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Sample CSV
              </button>
              <button
                onClick={() => parseJsonText(SAMPLE_JSON, 'Sample Shell Network (JSON)')}
                className="inline-flex items-center gap-1 text-[#A855F7] hover:underline whitespace-nowrap cursor-pointer"
              >
                <FileJson className="w-3.5 h-3.5" />
                Sample JSON
              </button>
            </div>
          </div>

          <label className="flex flex-col items-center justify-center gap-2 p-6 rounded-xl border border-dashed border-[#34304E] bg-[#11121D] hover:border-[#A855F7] transition-colors cursor-pointer">
            <Upload className="w-5 h-5 text-[#A855F7]" />
            <span className="text-[13px] text-[#F0EFF8]">Select a CSV or JSON transaction file (max 4 MB)</span>
            <span className="text-[11px] text-[#706F88]">Required fields: source, target, amount · Optional: timestamp, txType, currency, isSuspicious</span>
            <input
              type="file"
              accept=".csv,.json,text/csv,application/json"
              onChange={handleFileChange}
              className="hidden"
            />
          </label>

          {uploadError && (
            <div className="p-3 rounded-lg bg-[#FF5364]/10 border border-[#FF5364]/50 text-[12px] text-[#FF99A3]">
              {uploadError}
            </div>
          )}
          {uploadMessage && (
            <div className="p-3 rounded-lg bg-[#00D5C0]/10 border border-[#00D5C0]/40 text-[12px] text-[#9EF5EA] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#00D5C0] shrink-0" />
              <span>{uploadMessage}</span>
            </div>
          )}

          {rawRows.length > 0 && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12px]">
                <label className="space-y-1">
                  <span className="text-[#9292A8]">Dataset name</span>
                  <input
                    value={datasetName}
                    onChange={(e) => setDatasetName(e.target.value)}
                    placeholder="Q4 Wire Transfers"
                    className="w-full px-3 py-1.5 rounded-lg bg-[#090A12] border border-[#252238] text-[#F0EFF8] focus:outline-none focus:border-[#A855F7]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[#9292A8]">Description</span>
                  <input
                    value={datasetDesc}
                    onChange={(e) => setDatasetDesc(e.target.value)}
                    placeholder="Optional notes or origin"
                    className="w-full px-3 py-1.5 rounded-lg bg-[#090A12] border border-[#252238] text-[#F0EFF8] focus:outline-none focus:border-[#A855F7]"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[12px]">
                {(['source', 'target', 'amount', 'timestamp', 'txType', 'currency', 'isSuspicious'] as const).map((field) => (
                  <label key={field} className="space-y-1">
                    <span className="text-[#9292A8]">{field === 'isSuspicious' ? 'Label (opt)' : field}</span>
                    <select
                      value={mapping[field]}
                      onChange={(e) => setMapping((m) => ({ ...m, [field]: e.target.value }))}
                      className="w-full px-2 py-1.5 rounded-md bg-[#090A12] border border-[#252238] text-[#F0EFF8]"
                    >
                      <option value="">—</option>
                      {headers.map((h) => (
                        <option key={h} value={h}>{h}</option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                <span className="text-[#9292A8] font-mono tabular-nums">
                  {uploadFormat.toUpperCase()} · {rawRows.length} parsed · {validMappedRecords.length} valid · {invalidCount} skipped
                </span>
                <label className="inline-flex items-center gap-2 text-[#D8D6EB] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={activateOnUpload}
                    onChange={(e) => setActivateOnUpload(e.target.checked)}
                    className="accent-[#00D5C0]"
                  />
                  <span>Activate immediately</span>
                </label>
              </div>

              <div className="overflow-x-auto border border-[#252238] rounded-lg">
                <table className="w-full text-[11px] font-mono tabular-nums">
                  <thead className="bg-[#11121D] text-[#9292A8]">
                    <tr>
                      <th className="py-1.5 px-2.5 text-left">Source</th>
                      <th className="py-1.5 px-2.5 text-left">Target</th>
                      <th className="py-1.5 px-2.5 text-right">Amount</th>
                      <th className="py-1.5 px-2.5 text-left">Type</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#201D33]">
                    {validMappedRecords.slice(0, 5).map((r, i) => (
                      <tr key={i}>
                        <td className="py-1.5 px-2.5 text-[#F0EFF8]">{r.source}</td>
                        <td className="py-1.5 px-2.5 text-[#F0EFF8]">{r.target}</td>
                        <td className="py-1.5 px-2.5 text-right text-[#00D5C0]">${r.amount.toLocaleString()}</td>
                        <td className="py-1.5 px-2.5 text-[#9292A8]">{r.txType}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={handleUploadDataset}
                  disabled={uploading || validMappedRecords.length === 0}
                  className="flex-1 px-4 py-2 rounded-lg bg-[#00D5C0] hover:bg-[#00BDA9] text-[#090A12] text-sm font-semibold cursor-pointer disabled:opacity-50"
                >
                  {uploading ? 'Validating, training & saving...' : `Save & score ${validMappedRecords.length} records`}
                </button>
                <button
                  onClick={() => {
                    setRawRows([]);
                    setHeaders([]);
                    setUploadError(null);
                  }}
                  className="px-3 py-2 rounded-lg bg-[#11121D] border border-[#252238] text-[12px] text-[#9292A8] hover:text-[#F0EFF8] cursor-pointer"
                >
                  Clear
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Synthetic Financial Ecosystem Configurator */}
        <div className="xl:col-span-6 trace-surface rounded-xl p-6 space-y-5">
          <div>
            <h2 className="font-display text-[18px] font-semibold text-[#F0EFF8]">
              Synthetic financial ecosystem
            </h2>
            <p className="text-[12px] text-[#9292A8] mt-0.5">
              Regenerate the default simulated research dataset with controllable anomaly motifs and ground-truth labels
            </p>
          </div>

          <div className="grid grid-cols-2 gap-4 text-[13px]">
            <label className="space-y-1">
              <span className="text-[#9292A8]">Random seed</span>
              <input
                type="number"
                value={config.seed}
                onChange={(e) => setConfig((c) => ({ ...c, seed: Number(e.target.value) || 4207 }))}
                className="w-full px-3 py-1.5 rounded-lg bg-[#090A12] border border-[#252238] font-mono text-[#F0EFF8]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#9292A8]">Accounts ({config.accountCount})</span>
              <input
                type="range"
                min={48}
                max={160}
                step={8}
                value={config.accountCount}
                onChange={(e) => setConfig((c) => ({ ...c, accountCount: Number(e.target.value) }))}
                className="w-full accent-[#A855F7] mt-2"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#9292A8]">Network density ({config.density}/5)</span>
              <input
                type="range"
                min={1}
                max={5}
                step={1}
                value={config.density}
                onChange={(e) => setConfig((c) => ({ ...c, density: Number(e.target.value) }))}
                className="w-full accent-[#00D5C0] mt-2"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#9292A8]">Volume scale ({config.volumeScale.toFixed(1)}×)</span>
              <input
                type="range"
                min={0.5}
                max={2.5}
                step={0.1}
                value={config.volumeScale}
                onChange={(e) => setConfig((c) => ({ ...c, volumeScale: Number(e.target.value) }))}
                className="w-full accent-[#00D5C0] mt-2"
              />
            </label>
          </div>

          <div>
            <div className="text-[12px] text-[#9292A8] mb-2">Controlled anomaly scenarios</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[12px]">
              {[
                { key: 'circular_flow', label: 'Circular transaction flows' },
                { key: 'fan_in', label: 'Fan-in aggregation (smurfing)' },
                { key: 'layered_chain', label: 'Layered cross-border chain' },
                { key: 'rapid_passthrough', label: 'Rapid pass-through mules' },
                { key: 'concentration_shift', label: 'Counterparty concentration shift' },
              ].map((s) => {
                const k = s.key as keyof SimulatorConfig['scenarios'];
                return (
                  <label
                    key={s.key}
                    className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[#11121D] border border-[#252238] text-[#D8D6EB] cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={config.scenarios[k]}
                      onChange={(e) =>
                        setConfig((c) => ({ ...c, scenarios: { ...c.scenarios, [k]: e.target.checked } }))
                      }
                      className="accent-[#A855F7]"
                    />
                    <span>{s.label}</span>
                  </label>
                );
              })}
              <label className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[#11121D] border border-[#F49A45]/40 text-[#F8B778] cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.distributionShift}
                  onChange={(e) => setConfig((c) => ({ ...c, distributionShift: e.target.checked }))}
                  className="accent-[#F49A45]"
                />
                <span>Inject distribution shift</span>
              </label>
            </div>
          </div>

          {simMessage && (
            <div className="p-3 rounded-lg bg-[#11121D] border border-[#00D5C0]/40 text-[12px] text-[#B5F7EE] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#00D5C0] shrink-0" />
              <span>{simMessage}</span>
            </div>
          )}

          <button
            onClick={handleGenerate}
            disabled={generating}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#A855F7] hover:bg-[#9333EA] text-[#F0EFF8] text-sm font-medium cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${generating ? 'animate-spin' : ''}`} />
            {generating ? 'Generating & retraining...' : 'Generate ecosystem & retrain models'}
          </button>
        </div>
      </div>

      {/* Audit Log */}
      <div className="trace-surface rounded-xl p-5">
        <h2 className="font-display text-[17px] font-semibold text-[#F0EFF8] mb-3">
          System audit log
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-[12px] tabular-nums">
            <thead>
              <tr className="text-[#9292A8] border-b border-[#252238] text-left">
                <th className="py-2 pr-3 font-medium">Time</th>
                <th className="py-2 px-2 font-medium">Actor</th>
                <th className="py-2 px-2 font-medium">Action</th>
                <th className="py-2 pl-2 font-medium">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#201D33]">
              {auditLogs.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-6 text-center text-[#706F88]">
                    Audit entries will record here as models run, datasets change, and cases update.
                  </td>
                </tr>
              )}
              {auditLogs.slice(0, 14).map((log) => (
                <tr key={log.id}>
                  <td className="py-2 pr-3 font-mono text-[#706F88] whitespace-nowrap">{formatShortDate(log.timestamp)}</td>
                  <td className="py-2 px-2 text-[#F0EFF8] whitespace-nowrap">{log.actor}</td>
                  <td className="py-2 px-2 font-mono text-[#A855F7] whitespace-nowrap">{log.action}</td>
                  <td className="py-2 pl-2 text-[#B3B1C8]">{log.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
