import React, { useCallback, useEffect, useState } from 'react';
import Papa from 'papaparse';
import {
  CheckCircle2,
  Database,
  Download,
  FileJson,
  FileSpreadsheet,
  Play,
  Plus,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  DatasetRecord,
  ExperimentRun,
  ModelId,
  ModelMetrics,
  TransactionType,
} from '../shared/types.ts';
import { api, downloadAuthenticatedFile } from '../lib/api.ts';
import { formatPct, formatShortDate, modelShortLabel } from '../lib/format.ts';

interface ResearchLabProps {
  activeDatasetId?: string;
  onModelActivated: (modelId: ModelId) => void;
  onDatasetChanged?: () => void;
}

const LAB_SAMPLE_JSON = JSON.stringify(
  {
    transactions: [
      { source: 'LAB-A1', target: 'LAB-B2', amount: 64000, timestamp: '2026-12-27T09:10:00Z', txType: 'swift', currency: 'USD', isSuspicious: true },
      { source: 'LAB-B2', target: 'LAB-C3', amount: 61800, timestamp: '2026-12-27T09:42:00Z', txType: 'crypto_bridge', currency: 'USD', isSuspicious: true },
      { source: 'LAB-C3', target: 'LAB-A1', amount: 59500, timestamp: '2026-12-27T10:15:00Z', txType: 'wire', currency: 'USD', isSuspicious: true },
      { source: 'LAB-M1', target: 'LAB-HUB', amount: 9400, timestamp: '2026-12-28T13:05:00Z', txType: 'ach', currency: 'USD', isSuspicious: true },
      { source: 'LAB-M2', target: 'LAB-HUB', amount: 9550, timestamp: '2026-12-28T13:20:00Z', txType: 'ach', currency: 'USD', isSuspicious: true },
      { source: 'LAB-M3', target: 'LAB-HUB', amount: 9680, timestamp: '2026-12-28T13:34:00Z', txType: 'ach', currency: 'USD', isSuspicious: true },
      { source: 'LAB-R1', target: 'LAB-V1', amount: 1850, timestamp: '2026-12-28T15:10:00Z', txType: 'ach', currency: 'USD', isSuspicious: false },
      { source: 'LAB-R2', target: 'LAB-V1', amount: 2300, timestamp: '2026-12-28T16:00:00Z', txType: 'trade_settlement', currency: 'USD', isSuspicious: false },
      { source: 'LAB-R3', target: 'LAB-V2', amount: 4200, timestamp: '2026-12-29T10:30:00Z', txType: 'internal', currency: 'USD', isSuspicious: false },
      { source: 'LAB-R4', target: 'LAB-V2', amount: 3100, timestamp: '2026-12-29T11:45:00Z', txType: 'ach', currency: 'USD', isSuspicious: false },
    ],
  },
  null,
  2,
);

const ALLOWED_TX_TYPES: TransactionType[] = [
  'wire',
  'ach',
  'swift',
  'internal',
  'crypto_bridge',
  'trade_settlement',
];

function parseLabRows(rows: Array<Record<string, unknown>>) {
  return rows
    .map((row) => {
      const entries = Object.entries(row);
      const getVal = (keys: string[]) => {
        const hit = entries.find(([k]) => keys.some((t) => k.toLowerCase().includes(t)));
        return hit ? hit[1] : undefined;
      };
      const source = String(getVal(['source', 'from', 'sender', 'src']) ?? '').trim();
      const target = String(getVal(['target', 'to', 'receiver', 'dst', 'dest']) ?? '').trim();
      const amount = Number(String(getVal(['amount', 'value', 'sum', 'amt']) ?? '').replace(/[,$\s]/g, ''));
      const tsRaw = String(getVal(['time', 'date', 'ts']) ?? '').trim();
      const typeRaw = String(getVal(['type', 'rail', 'channel']) ?? '').trim().toLowerCase();
      const currRaw = String(getVal(['curr', 'ccy']) ?? '').trim();
      const suspRaw = getVal(['suspicious', 'label', 'fraud', 'flag']);
      let isSuspicious: boolean | undefined;
      if (typeof suspRaw === 'boolean') isSuspicious = suspRaw;
      else if (typeof suspRaw === 'string') {
        const s = suspRaw.trim().toLowerCase();
        if (s === 'true' || s === '1' || s === 'yes') isSuspicious = true;
        else if (s === 'false' || s === '0' || s === 'no') isSuspicious = false;
      }
      const txType: TransactionType = ALLOWED_TX_TYPES.includes(typeRaw as TransactionType)
        ? (typeRaw as TransactionType)
        : 'wire';
      return {
        source,
        target,
        amount,
        timestamp: tsRaw || undefined,
        txType,
        currency: currRaw || 'USD',
        ...(isSuspicious !== undefined ? { isSuspicious } : {}),
      };
    })
    .filter((r) => r.source && r.target && r.source !== r.target && Number.isFinite(r.amount) && r.amount > 0);
}

const FEATURE_OPTIONS = [
  { key: 'logVolume', label: 'Log volume' },
  { key: 'txCountNorm', label: 'Tx count' },
  { key: 'inOutBalance', label: 'In/Out skew' },
  { key: 'passThroughRatio', label: 'Pass-through ratio' },
  { key: 'concentrationRatio', label: 'Concentration' },
  { key: 'velocityBurst', label: 'Velocity burst' },
  { key: 'cycleMembership', label: 'Cycle membership' },
  { key: 'fanInRatio', label: 'Fan-in ratio' },
  { key: 'chainDepth', label: 'Layering depth' },
  { key: 'neighborAvgRisk', label: 'Neighbor risk' },
  { key: 'temporalRecencyWeight', label: 'Temporal recency' },
  { key: 'volumeDriftZ', label: 'Volume drift z' },
  { key: 'crossBorderRatio', label: 'Cross-border share' },
  { key: 'nightActivityRatio', label: 'Off-hours ratio' },
];

const EXPERIMENT_CATALOG: Array<{ code: ExperimentRun['experimentCode']; name: string; desc: string }> = [
  { code: 'A', name: 'Exp A · Static vs Temporal', desc: 'Static GCN against time-decayed Temporal Attention GNN' },
  { code: 'B', name: 'Exp B · Known vs Unseen', desc: 'Hold out layered_chain motif to test generalization' },
  { code: 'C', name: 'Exp C · Incomplete History', desc: 'Evaluate 100%, 70%, and 45% observed edge visibility' },
  { code: 'D', name: 'Exp D · Distribution Shift', desc: 'Re-score under +48% volume shift and off-hours drift' },
  { code: 'E', name: 'Exp E · Individual vs Ensemble', desc: 'Compare single models to weighted IF+XGB+TGNN ensemble' },
  { code: 'F', name: 'Exp F · Uncertainty-Aware', desc: 'Defer top 15% highest-uncertainty accounts to human review' },
  { code: 'ABLATION', name: 'Ablation Study', desc: 'Remove temporal, graph, and jurisdiction feature families' },
];

const tooltipStyle = {
  backgroundColor: '#11121D',
  border: '1px solid #2D2944',
  borderRadius: '8px',
  fontSize: '12px',
  color: '#F0EFF8',
};

export function ResearchLab({ activeDatasetId, onModelActivated, onDatasetChanged }: ResearchLabProps) {
  const [models, setModels] = useState<ModelMetrics[]>([]);
  const [activeModelId, setActiveModelId] = useState<ModelId>('temporal_gnn');
  const [selectedModelId, setSelectedModelId] = useState<ModelId>('temporal_gnn');
  const [experiments, setExperiments] = useState<ExperimentRun[]>([]);
  const [datasets, setDatasets] = useState<DatasetRecord[]>([]);
  const [currentDatasetId, setCurrentDatasetId] = useState<string>(activeDatasetId ?? 'DS-SIM-DEFAULT');
  const [switchingDs, setSwitchingDs] = useState(false);

  const [addOpen, setAddOpen] = useState(false);
  const [newDsName, setNewDsName] = useState('');
  const [newDsDesc, setNewDsDesc] = useState('');
  const [newDsFormat, setNewDsFormat] = useState<'csv' | 'json'>('json');
  const [parsedRecords, setParsedRecords] = useState<ReturnType<typeof parseLabRows>>([]);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadingDs, setUploadingDs] = useState(false);

  const [loading, setLoading] = useState(true);
  const [training, setTraining] = useState(false);
  const [runningExp, setRunningExp] = useState<string | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [curveMode, setCurveMode] = useState<'pr' | 'roc'>('pr');

  const [enabledFeatures, setEnabledFeatures] = useState<string[]>(FEATURE_OPTIONS.map((f) => f.key));
  const [hp, setHp] = useState<Record<string, number>>({
    epochs: 130,
    learningRate: 0.28,
    temporalDecay: 0.26,
    nTrees: 38,
    mcPasses: 10,
  });

  const loadLab = useCallback(async () => {
    setLoading(true);
    try {
      const [data, dsRes] = await Promise.all([api.getModels(), api.listDatasets()]);
      setModels(data.models);
      setActiveModelId(data.activeModelId);
      setExperiments(data.experiments);
      setDatasets(dsRes.datasets);
      setCurrentDatasetId(dsRes.activeDatasetId);
    } finally {
      setLoading(false);
    }
  }, [activeDatasetId]);

  useEffect(() => {
    loadLab();
  }, [loadLab]);

  const handleSwitchDataset = async (nextId: string) => {
    if (!nextId || nextId === currentDatasetId) return;
    setSwitchingDs(true);
    setStatusMessage(null);
    try {
      const res = await api.activateDataset(nextId);
      setCurrentDatasetId(res.activeDatasetId);
      await loadLab();
      onDatasetChanged?.();
      setStatusMessage(`Switched Research Lab dataset to "${res.dataset.name}" and refreshed model benchmarks.`);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Unable to switch dataset.');
    } finally {
      setSwitchingDs(false);
    }
  };

  const handleParseFile = (e: React.ChangeEvent<HTMLInputElement>) => {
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
      const text = String(reader.result ?? '');
      setUploadError(null);
      try {
        let rows: Array<Record<string, unknown>> = [];
        if (isJson) {
          setNewDsFormat('json');
          const parsed = JSON.parse(text) as unknown;
          const arr = Array.isArray(parsed)
            ? parsed
            : (parsed as Record<string, unknown>)?.transactions ??
              (parsed as Record<string, unknown>)?.records ??
              (parsed as Record<string, unknown>)?.data;
          if (!Array.isArray(arr)) throw new Error('JSON must be an array or have a transactions/records/data array.');
          rows = arr.filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === 'object' && !Array.isArray(x)).slice(0, 1000);
        } else {
          setNewDsFormat('csv');
          const parsed = Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: true });
          if (parsed.errors.length > 0 && parsed.data.length === 0) throw new Error(parsed.errors[0].message);
          rows = parsed.data.slice(0, 1000);
        }
        const valid = parseLabRows(rows);
        if (valid.length === 0) throw new Error('No valid records found (require source, target, amount > 0).');
        setParsedRecords(valid);
        if (!newDsName) setNewDsName(baseName || `Research Batch (${isJson ? 'JSON' : 'CSV'})`);
      } catch (err) {
        setParsedRecords([]);
        setUploadError(err instanceof Error ? err.message : 'Unable to parse file.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleLoadSample = () => {
    setUploadError(null);
    setNewDsFormat('json');
    const parsed = JSON.parse(LAB_SAMPLE_JSON) as { transactions: Array<Record<string, unknown>> };
    setParsedRecords(parseLabRows(parsed.transactions));
    setNewDsName('Lab Benchmark Ring & Smurfing');
    setNewDsDesc('Labeled synthetic benchmark for Research Lab model comparison');
  };

  const handleSaveNewDataset = async () => {
    if (parsedRecords.length === 0) return;
    setUploadingDs(true);
    setUploadError(null);
    try {
      const res = await api.uploadDataset({
        name: newDsName.trim() || `Lab Dataset ${new Date().toISOString().slice(0, 10)}`,
        description: newDsDesc.trim() || `${parsedRecords.length} ${newDsFormat.toUpperCase()} records added from Research Lab`,
        format: newDsFormat,
        activate: true,
        records: parsedRecords,
      });
      setDatasets(res.datasets);
      setCurrentDatasetId(res.activeDatasetId);
      setParsedRecords([]);
      setNewDsName('');
      setNewDsDesc('');
      setAddOpen(false);
      await loadLab();
      onDatasetChanged?.();
      setStatusMessage(`Added "${res.dataset.name}" (${res.ingestedCount} transfers) and evaluated all 5 models.`);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Dataset upload failed.');
    } finally {
      setUploadingDs(false);
    }
  };

  const handleExport = async (key: string, url: string, filename: string) => {
    setExporting(key);
    setStatusMessage(null);
    try {
      await downloadAuthenticatedFile(url, filename);
      setStatusMessage(`Exported ${filename}.`);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setExporting(null);
    }
  };

  const selectedModel = models.find((m) => m.modelId === selectedModelId) ?? models[0];

  const handleActivate = async (modelId: ModelId) => {
    await api.activateModel(modelId);
    setActiveModelId(modelId);
    onModelActivated(modelId);
    setStatusMessage(`Live scoring pipeline switched to ${modelShortLabel(modelId)}.`);
  };

  const handleTrain = async () => {
    setTraining(true);
    setStatusMessage(null);
    try {
      const res = await api.trainModel({
        modelId: selectedModelId,
        enabledFeatures,
        hyperparameters: hp,
      });
      setModels((prev) => prev.map((m) => (m.modelId === selectedModelId ? res.model : m)));
      setStatusMessage(
        `Retrained ${res.model.modelName} (${res.model.featureCount} features) — F1 ${res.model.f1.toFixed(3)}, PR-AUC ${res.model.prAuc.toFixed(3)}.`,
      );
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Training failed.');
    } finally {
      setTraining(false);
    }
  };

  const handleRunExperiment = async (code: ExperimentRun['experimentCode']) => {
    setRunningExp(code);
    setStatusMessage(null);
    try {
      const res = await api.runExperiment(code);
      setExperiments((prev) => [res.experiment, ...prev]);
      setStatusMessage(`Recorded ${res.experiment.id}: ${res.experiment.title}.`);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Experiment execution failed.');
    } finally {
      setRunningExp(null);
    }
  };

  const toggleFeature = (key: string) => {
    setEnabledFeatures((prev) => {
      if (prev.includes(key)) {
        if (prev.length <= 3) return prev;
        return prev.filter((k) => k !== key);
      }
      return [...prev, key];
    });
  };

  const latestExp = experiments[0];

  if (loading && models.length === 0) {
    return <div className="h-64 rounded-xl bg-[#171526] border border-[#252238] animate-pulse" />;
  }

  return (
    <div className="space-y-6 pb-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[26px] font-semibold tracking-[-0.02em] text-[#F0EFF8]">
            Research Laboratory
          </h1>
          <p className="text-[13px] text-[#9292A8] mt-1">
            Reproducible training, holdout evaluation, and ablation experiments executed natively on the active transaction graph
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[12px] text-[#9292A8] mr-1">
            Active scorer: <span className="text-[#00D5C0] font-medium">{modelShortLabel(activeModelId)}</span>
          </span>
          <button
            onClick={() => handleExport('results-csv', '/api/experiments/export.csv', 'trace-research-benchmarks.csv')}
            disabled={exporting !== null}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#171526] hover:bg-[#1E1B30] border border-[#252238] text-[12px] font-medium text-[#F0EFF8] whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5 text-[#00D5C0]" />
            {exporting === 'results-csv' ? 'Exporting...' : 'Results CSV'}
          </button>
          <button
            onClick={() => handleExport('results-json', '/api/experiments/export', 'trace-research-results.json')}
            disabled={exporting !== null}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#171526] hover:bg-[#1E1B30] border border-[#252238] text-[12px] font-medium text-[#F0EFF8] whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5 text-[#A855F7]" />
            {exporting === 'results-json' ? 'Exporting...' : 'Results JSON'}
          </button>
        </div>
      </div>

      {/* Dataset Toolbar (Switch, Add Dataset, Export Active Dataset) */}
      <div className="trace-panel rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <Database className="w-4 h-4 text-[#00D5C0] shrink-0" />
          <span className="text-[12px] text-[#9292A8]">Dataset:</span>
          <select
            value={currentDatasetId}
            disabled={switchingDs}
            onChange={(e) => handleSwitchDataset(e.target.value)}
            className="px-3 py-1.5 rounded-lg bg-[#090A12] border border-[#252238] text-[13px] text-[#F0EFF8] focus:outline-none focus:border-[#A855F7] max-w-[280px]"
          >
            {datasets.map((ds) => (
              <option key={ds.id} value={ds.id}>
                {ds.name} ({ds.transactionCount} tx · {ds.format.toUpperCase()})
              </option>
            ))}
          </select>
          <button
            onClick={() => {
              setAddOpen((v) => !v);
              setUploadError(null);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#A855F7] hover:bg-[#9333EA] text-[12px] font-medium text-[#F0EFF8] whitespace-nowrap cursor-pointer"
          >
            {addOpen ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            {addOpen ? 'Close' : 'Add dataset'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[12px]">
          <button
            onClick={() =>
              handleExport(
                'ds-csv',
                `/api/datasets/${encodeURIComponent(currentDatasetId)}/export?format=csv`,
                `trace-dataset-${currentDatasetId.toLowerCase()}.csv`,
              )
            }
            disabled={exporting !== null}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#11121D] hover:bg-[#1E1B30] border border-[#252238] text-[#D8D6EB] whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-[#00D5C0]" />
            {exporting === 'ds-csv' ? 'Exporting...' : 'Export Dataset CSV'}
          </button>
          <button
            onClick={() =>
              handleExport(
                'ds-json',
                `/api/datasets/${encodeURIComponent(currentDatasetId)}/export?format=json`,
                `trace-dataset-${currentDatasetId.toLowerCase()}.json`,
              )
            }
            disabled={exporting !== null}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#11121D] hover:bg-[#1E1B30] border border-[#252238] text-[#D8D6EB] whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            <FileJson className="w-3.5 h-3.5 text-[#A855F7]" />
            {exporting === 'ds-json' ? 'Exporting...' : 'Export Dataset JSON'}
          </button>
        </div>
      </div>

      {/* Inline Add Dataset Panel */}
      {addOpen && (
        <div className="trace-surface rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-[17px] font-semibold text-[#F0EFF8]">
                Add dataset for Research Lab
              </h2>
              <p className="text-[12px] text-[#9292A8]">
                Upload a CSV or JSON transaction file (or load the labeled benchmark sample) to immediately evaluate all 5 ML models
              </p>
            </div>
            <button
              onClick={handleLoadSample}
              className="text-[12px] text-[#00D5C0] hover:underline whitespace-nowrap cursor-pointer"
            >
              Load benchmark sample (JSON)
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-[12px]">
            <label className="space-y-1">
              <span className="text-[#9292A8]">Dataset name</span>
              <input
                value={newDsName}
                onChange={(e) => setNewDsName(e.target.value)}
                placeholder="e.g., Holdout Wire Batch"
                className="w-full px-3 py-1.5 rounded-lg bg-[#090A12] border border-[#252238] text-[#F0EFF8] focus:outline-none focus:border-[#A855F7]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#9292A8]">Description (optional)</span>
              <input
                value={newDsDesc}
                onChange={(e) => setNewDsDesc(e.target.value)}
                placeholder="Source or experiment notes"
                className="w-full px-3 py-1.5 rounded-lg bg-[#090A12] border border-[#252238] text-[#F0EFF8] focus:outline-none focus:border-[#A855F7]"
              />
            </label>
            <label className="flex items-center justify-center gap-2 px-3 py-2 mt-4 md:mt-5 rounded-lg border border-dashed border-[#34304E] bg-[#11121D] hover:border-[#A855F7] text-[#F0EFF8] cursor-pointer">
              <Upload className="w-4 h-4 text-[#A855F7]" />
              <span>Choose CSV / JSON file</span>
              <input type="file" accept=".csv,.json,text/csv,application/json" onChange={handleParseFile} className="hidden" />
            </label>
          </div>

          {uploadError && (
            <div className="p-3 rounded-lg bg-[#FF5364]/10 border border-[#FF5364]/45 text-[12px] text-[#FF99A3]">
              {uploadError}
            </div>
          )}

          {parsedRecords.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#252238]">
              <span className="text-[12px] font-mono text-[#9292A8] tabular-nums">
                Ready: {parsedRecords.length} valid {newDsFormat.toUpperCase()} transactions
              </span>
              <button
                onClick={handleSaveNewDataset}
                disabled={uploadingDs}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#00D5C0] hover:bg-[#00BDA9] text-[#090A12] text-[13px] font-semibold cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${uploadingDs ? 'animate-spin' : ''}`} />
                {uploadingDs ? 'Adding & training...' : 'Add dataset & evaluate models'}
              </button>
            </div>
          )}
        </div>
      )}

      {selectedModel?.labelSource === 'structural_proxy' && (
        <div className="px-4 py-2.5 rounded-lg bg-[#F49A45]/10 border border-[#F49A45]/45 text-[12px] text-[#F8B778]">
          Active dataset has fewer than 2 ground-truth suspicious labels. Metrics are transparently evaluated against derived structural proxy targets (cycle, fan-in, pass-through, and velocity heuristics).
        </div>
      )}

      {statusMessage && (
        <div className="px-4 py-2.5 rounded-lg bg-[#11121D] border border-[#34304E] text-[13px] text-[#E4DDFC] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-[#00D5C0] shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {/* Model Comparison Table */}
      <div className="trace-surface rounded-xl p-5">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="font-display text-[17px] font-semibold text-[#F0EFF8]">Model benchmark comparison</h2>
            <p className="text-[12px] text-[#9292A8]">Holdout 65/35 deterministic split on the current ecosystem snapshot</p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[13px] tabular-nums">
            <thead>
              <tr className="text-[#9292A8] border-b border-[#252238] text-left">
                <th className="py-2 pr-3 font-medium">Model</th>
                <th className="py-2 px-2 font-medium text-right">Precision</th>
                <th className="py-2 px-2 font-medium text-right">Recall</th>
                <th className="py-2 px-2 font-medium text-right">F1</th>
                <th className="py-2 px-2 font-medium text-right">PR-AUC</th>
                <th className="py-2 px-2 font-medium text-right">ROC-AUC</th>
                <th className="py-2 px-2 font-medium text-right">FPR</th>
                <th className="py-2 px-2 font-medium text-right">Shift F1</th>
                <th className="py-2 px-2 font-medium text-right">Lead</th>
                <th className="py-2 px-2 font-medium text-right">Latency</th>
                <th className="py-2 pl-3 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#201D33]">
              {models.map((mod) => {
                const isSelected = mod.modelId === selectedModelId;
                const isActive = mod.modelId === activeModelId;
                return (
                  <tr
                    key={mod.modelId}
                    onClick={() => setSelectedModelId(mod.modelId)}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-[#1E1B30]' : 'hover:bg-[#1E1B30]/50'
                    }`}
                  >
                    <td className="py-2.5 pr-3">
                      <div className="font-medium text-[#F0EFF8]">{mod.modelName}</div>
                      <div className="text-[11px] text-[#706F88]">v{mod.version} · {mod.family}</div>
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono">{mod.precision.toFixed(3)}</td>
                    <td className="py-2.5 px-2 text-right font-mono">{mod.recall.toFixed(3)}</td>
                    <td className="py-2.5 px-2 text-right font-mono font-semibold text-[#F0EFF8]">{mod.f1.toFixed(3)}</td>
                    <td className="py-2.5 px-2 text-right font-mono text-[#00D5C0]">{mod.prAuc.toFixed(3)}</td>
                    <td className="py-2.5 px-2 text-right font-mono">{mod.rocAuc.toFixed(3)}</td>
                    <td className="py-2.5 px-2 text-right font-mono text-[#9292A8]">{formatPct(mod.fpr, 1)}</td>
                    <td className="py-2.5 px-2 text-right font-mono text-[#F49A45]">{mod.shiftF1.toFixed(3)}</td>
                    <td className="py-2.5 px-2 text-right font-mono">{mod.leadTimeHours.toFixed(1)}h</td>
                    <td className="py-2.5 px-2 text-right font-mono text-[#9292A8]">{mod.latencyMs.toFixed(1)}ms</td>
                    <td className="py-2.5 pl-3 text-right">
                      {isActive ? (
                        <span className="text-[12px] text-[#00D5C0] font-medium">Active</span>
                      ) : (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleActivate(mod.modelId);
                          }}
                          className="text-[12px] text-[#A855F7] hover:text-[#C084FC] font-medium cursor-pointer whitespace-nowrap"
                        >
                          Activate
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Model Workbench: Curves + Training Config */}
      {selectedModel && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
          <div className="xl:col-span-7 trace-surface rounded-xl p-5 flex flex-col">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h2 className="font-display text-[17px] font-semibold text-[#F0EFF8]">
                  {selectedModel.modelName} diagnostics
                </h2>
                <p className="text-[12px] text-[#9292A8]">
                  Hash {selectedModel.datasetHash} · Brier {selectedModel.brierScore.toFixed(3)} · ECE {selectedModel.ece.toFixed(3)}
                </p>
              </div>
              <div className="inline-flex p-1 rounded-lg bg-[#11121D] border border-[#252238]">
                <button
                  onClick={() => setCurveMode('pr')}
                  className={`px-3 py-1 rounded-md text-[12px] cursor-pointer ${
                    curveMode === 'pr' ? 'bg-[#1E1B30] text-[#F0EFF8]' : 'text-[#9292A8]'
                  }`}
                >
                  PR curve
                </button>
                <button
                  onClick={() => setCurveMode('roc')}
                  className={`px-3 py-1 rounded-md text-[12px] cursor-pointer ${
                    curveMode === 'roc' ? 'bg-[#1E1B30] text-[#F0EFF8]' : 'text-[#9292A8]'
                  }`}
                >
                  ROC curve
                </button>
              </div>
            </div>

            <div className="h-[220px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={
                    curveMode === 'pr'
                      ? selectedModel.prCurve.map((p) => ({ x: p.recall, y: p.precision }))
                      : selectedModel.rocCurve.map((p) => ({ x: p.fpr, y: p.tpr }))
                  }
                  margin={{ top: 8, right: 12, left: -16, bottom: 4 }}
                >
                  <CartesianGrid stroke="#201D33" strokeDasharray="3 3" />
                  <XAxis
                    dataKey="x"
                    stroke="#62627A"
                    fontSize={11}
                    domain={[0, 1]}
                    type="number"
                  />
                  <YAxis stroke="#62627A" fontSize={11} domain={[0, 1]} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Line
                    type="monotone"
                    dataKey="y"
                    name={curveMode === 'pr' ? 'Precision' : 'True Positive Rate'}
                    stroke={curveMode === 'pr' ? '#00D5C0' : '#A855F7'}
                    strokeWidth={2.2}
                    dot={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>

            {/* Confusion matrix + Top features */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mt-5 pt-4 border-t border-[#252238]">
              <div>
                <h3 className="text-[12px] font-medium text-[#9292A8] mb-2">Confusion matrix (holdout)</h3>
                <div className="grid grid-cols-2 gap-2 text-[12px] font-mono tabular-nums">
                  <div className="p-2.5 rounded-lg bg-[#11121D] border border-[#252238]">
                    <div className="text-[#00D5C0]">TP</div>
                    <div className="text-[18px] text-[#F0EFF8]">{selectedModel.confusionMatrix.tp}</div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[#11121D] border border-[#252238]">
                    <div className="text-[#F49A45]">FP</div>
                    <div className="text-[18px] text-[#F0EFF8]">{selectedModel.confusionMatrix.fp}</div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[#11121D] border border-[#252238]">
                    <div className="text-[#FF5364]">FN</div>
                    <div className="text-[18px] text-[#F0EFF8]">{selectedModel.confusionMatrix.fn}</div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[#11121D] border border-[#252238]">
                    <div className="text-[#9292A8]">TN</div>
                    <div className="text-[18px] text-[#F0EFF8]">{selectedModel.confusionMatrix.tn}</div>
                  </div>
                </div>
              </div>

              <div>
                <h3 className="text-[12px] font-medium text-[#9292A8] mb-2">Top learned feature weights</h3>
                <div className="space-y-1.5">
                  {selectedModel.featureImportances.slice(0, 5).map((fi) => (
                    <div key={fi.feature} className="space-y-0.5">
                      <div className="flex justify-between text-[11px] font-mono">
                        <span className="text-[#D8D6EB] truncate">{fi.feature}</span>
                        <span className="text-[#9292A8]">{(fi.importance * 100).toFixed(1)}%</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-[#11121D] overflow-hidden">
                        <div
                          className="h-full bg-[#A855F7]"
                          style={{ width: `${Math.min(100, fi.importance * 260)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Retrain Controls */}
          <div className="xl:col-span-5 trace-surface rounded-xl p-5 flex flex-col justify-between">
            <div className="space-y-4">
              <div>
                <h2 className="font-display text-[17px] font-semibold text-[#F0EFF8]">
                  Training &amp; feature configuration
                </h2>
                <p className="text-[12px] text-[#9292A8] mt-0.5">{selectedModel.notes}</p>
              </div>

              <div className="grid grid-cols-2 gap-3 text-[12px]">
                {(selectedModelId === 'temporal_gnn' || selectedModelId === 'static_gcn') && (
                  <>
                    <label className="space-y-1">
                      <span className="text-[#9292A8]">Epochs ({hp.epochs})</span>
                      <input
                        type="range"
                        min={40}
                        max={220}
                        step={10}
                        value={hp.epochs}
                        onChange={(e) => setHp((p) => ({ ...p, epochs: Number(e.target.value) }))}
                        className="w-full accent-[#A855F7]"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[#9292A8]">Learning rate ({hp.learningRate})</span>
                      <input
                        type="range"
                        min={0.05}
                        max={0.5}
                        step={0.05}
                        value={hp.learningRate}
                        onChange={(e) => setHp((p) => ({ ...p, learningRate: Number(e.target.value) }))}
                        className="w-full accent-[#A855F7]"
                      />
                    </label>
                  </>
                )}
                {selectedModelId === 'temporal_gnn' && (
                  <>
                    <label className="space-y-1">
                      <span className="text-[#9292A8]">Temporal decay λ ({hp.temporalDecay})</span>
                      <input
                        type="range"
                        min={0.05}
                        max={0.8}
                        step={0.05}
                        value={hp.temporalDecay}
                        onChange={(e) => setHp((p) => ({ ...p, temporalDecay: Number(e.target.value) }))}
                        className="w-full accent-[#00D5C0]"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[#9292A8]">MC dropout passes ({hp.mcPasses})</span>
                      <input
                        type="range"
                        min={6}
                        max={20}
                        step={2}
                        value={hp.mcPasses}
                        onChange={(e) => setHp((p) => ({ ...p, mcPasses: Number(e.target.value) }))}
                        className="w-full accent-[#00D5C0]"
                      />
                    </label>
                  </>
                )}
                {(selectedModelId === 'isolation_forest' || selectedModelId === 'xgboost') && (
                  <label className="space-y-1 col-span-2">
                    <span className="text-[#9292A8]">Ensemble trees ({hp.nTrees})</span>
                    <input
                      type="range"
                      min={12}
                      max={72}
                      step={4}
                      value={hp.nTrees}
                      onChange={(e) => setHp((p) => ({ ...p, nTrees: Number(e.target.value) }))}
                      className="w-full accent-[#A855F7]"
                    />
                  </label>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between text-[12px] text-[#9292A8] mb-2">
                  <span>Enabled features ({enabledFeatures.length}/14)</span>
                  <button
                    onClick={() => setEnabledFeatures(FEATURE_OPTIONS.map((f) => f.key))}
                    className="text-[#00D5C0] hover:underline cursor-pointer"
                  >
                    Select all
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-1.5 text-[12px]">
                  {FEATURE_OPTIONS.map((f) => {
                    const checked = enabledFeatures.includes(f.key);
                    return (
                      <label
                        key={f.key}
                        className={`flex items-center gap-2 px-2.5 py-1.5 rounded-md border cursor-pointer transition-colors ${
                          checked
                            ? 'bg-[#1E1B30] border-[#34304E] text-[#F0EFF8]'
                            : 'bg-[#11121D] border-[#201D33] text-[#706F88]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleFeature(f.key)}
                          className="accent-[#A855F7]"
                        />
                        <span className="truncate">{f.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>

            <button
              onClick={handleTrain}
              disabled={training}
              className="mt-5 w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#A855F7] hover:bg-[#9333EA] text-[#F0EFF8] text-sm font-medium transition-colors cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 ${training ? 'animate-spin' : ''}`} />
              {training ? 'Training model...' : `Retrain ${modelShortLabel(selectedModelId)}`}
            </button>
          </div>
        </div>
      )}

      {/* Experiments A–F & Ablation Suite */}
      <div className="trace-surface rounded-xl p-5 space-y-5">
        <div>
          <h2 className="font-display text-[18px] font-semibold text-[#F0EFF8]">
            Controlled research experiments &amp; ablation studies
          </h2>
          <p className="text-[12px] text-[#9292A8] mt-0.5">
            Each run executes on the live backend engine and records configuration hashes, seeds, and exact holdout metrics
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
          {EXPERIMENT_CATALOG.map((exp) => (
            <div key={exp.code} className="p-3.5 rounded-lg bg-[#11121D] border border-[#252238] flex flex-col justify-between gap-3">
              <div>
                <div className="text-[13px] font-medium text-[#F0EFF8]">{exp.name}</div>
                <p className="text-[12px] text-[#9292A8] mt-1">{exp.desc}</p>
              </div>
              <button
                onClick={() => handleRunExperiment(exp.code)}
                disabled={runningExp !== null}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md bg-[#171526] hover:bg-[#1E1B30] border border-[#34304E] text-[12px] text-[#00D5C0] font-medium cursor-pointer disabled:opacity-50"
              >
                <Play className="w-3 h-3" />
                {runningExp === exp.code ? 'Running...' : 'Run experiment'}
              </button>
            </div>
          ))}
        </div>

        {/* Latest experiment chart */}
        {latestExp && (
          <div className="pt-4 border-t border-[#252238] grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            <div className="xl:col-span-5 space-y-2">
              <div className="text-[12px] font-mono text-[#9292A8]">
                {latestExp.id} · hash {latestExp.configHash} · seed {latestExp.datasetSeed}
              </div>
              <h3 className="font-display text-[17px] font-semibold text-[#F0EFF8]">{latestExp.title}</h3>
              <p className="text-[13px] text-[#B3B1C8] leading-relaxed">{latestExp.hypothesis}</p>
              <p className="text-[13px] text-[#00D5C0] pt-1">{latestExp.summary}</p>
              <div className="text-[12px] text-[#9292A8] pt-1">
                Highest measured outcome: <span className="text-[#F0EFF8] font-medium">{latestExp.winner}</span>
              </div>
            </div>
            <div className="xl:col-span-7 h-[210px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={latestExp.variants} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid stroke="#201D33" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="name" stroke="#62627A" fontSize={10} tickLine={false} axisLine={false} />
                  <YAxis stroke="#62627A" fontSize={11} domain={[0, 1]} tickLine={false} axisLine={false} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Bar dataKey="precision" name="Precision" fill="#A855F7" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="recall" name="Recall" fill="#00D5C0" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="f1" name="F1" fill="#F49A45" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {/* Experiment History Table */}
        <div className="pt-4 border-t border-[#252238]">
          <h3 className="text-[13px] font-medium text-[#9292A8] mb-2">Recorded experiment history ({experiments.length})</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-[12px] tabular-nums">
              <thead>
                <tr className="text-[#9292A8] border-b border-[#252238] text-left">
                  <th className="py-2 pr-3 font-medium">Run ID</th>
                  <th className="py-2 px-2 font-medium">Experiment</th>
                  <th className="py-2 px-2 font-medium">Hash</th>
                  <th className="py-2 px-2 font-medium">Top Variant</th>
                  <th className="py-2 pl-2 font-medium text-right">Executed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#201D33]">
                {experiments.slice(0, 8).map((run) => (
                  <tr key={run.id} className="hover:bg-[#1E1B30]/40">
                    <td className="py-2 pr-3 font-mono text-[#A855F7]">{run.id}</td>
                    <td className="py-2 px-2 text-[#F0EFF8]">{run.title}</td>
                    <td className="py-2 px-2 font-mono text-[#9292A8]">{run.configHash}</td>
                    <td className="py-2 px-2 text-[#00D5C0]">{run.winner}</td>
                    <td className="py-2 pl-2 text-right font-mono text-[#9292A8]">{formatShortDate(run.ranAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
