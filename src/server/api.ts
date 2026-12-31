// Browser port of the former Express server: same routes, running client-side.
import { z } from 'zod';
import type { CaseStatus, ExperimentRun, InvestigationCase, ModelId } from '../shared/types.ts';
import { scoreToRiskLevel } from './ecosystem.ts';
import { runResearchExperiment } from './mlEngine.ts';
import { TraceStore, type SessionInfo } from './store.ts';

interface Request { params: Record<string, string>; query: Record<string, string>; body: any; headers: Record<string, string> }
interface Response {
  status(code: number): Response;
  json(data: unknown): void;
  send(data: string): void;
  setHeader(name: string, value: string): void;
}
type NextFunction = () => void;
type Handler = (req: Request, res: Response, next: NextFunction) => void;

const routes: { method: string; path: string; handlers: Handler[] }[] = [];
const add = (method: string) => (path: string, ...handlers: Handler[]) => void routes.push({ method, path, handlers });
const app = { get: add('GET'), post: add('POST'), patch: add('PATCH'), delete: add('DELETE') };

let instance: TraceStore | undefined;
const store = new Proxy({} as TraceStore, {
  get: (_t, key) => {
    instance ??= new TraceStore();
    const value = Reflect.get(instance, key);
    return typeof value === 'function' ? value.bind(instance) : value;
  },
  set: (_t, key, value) => Reflect.set((instance ??= new TraceStore()), key, value),
});

// Sessions survive a page refresh within the same tab.
const SESSION_KEY = 'trace-sessions';

function restoreSessions() {
  const map = (store as unknown as { sessions: Map<string, SessionInfo> }).sessions;
  if (map.size) return;
  try {
    for (const [token, s] of JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? '[]')) map.set(token, s);
  } catch { /* storage unavailable */ }
}

function saveSessions() {
  const map = (store as unknown as { sessions: Map<string, SessionInfo> }).sessions;
  try { sessionStorage.setItem(SESSION_KEY, JSON.stringify([...map])); } catch { /* storage unavailable */ }
}

export class LocalSocket {
  static OPEN = 1;
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  readyState = 1;
  constructor(url: string) {
    sockets.add(this);
    const token = new URL(url).searchParams.get('token') ?? undefined;
    setTimeout(() => {
      if (this.readyState !== 1) return;
      this.onopen?.();
      this.emit(
        store.getSession(token)
          ? { event: 'init', payload: { activeModelId: store.activeModelId, activeDatasetId: store.activeDatasetId, liveStreamActive: store.liveStreamActive, metrics: store.getOverviewPayload().metrics, recentNotifications: store.notifications.slice(0, 12) } }
          : { event: 'public:stats', payload: store.getPublicStats() },
      );
    }, 0);
  }
  emit(frame: unknown) { this.onmessage?.({ data: JSON.stringify(frame) }); }
  send() {}
  close() { this.readyState = 3; sockets.delete(this); }
}
const sockets = new Set<LocalSocket>();

function broadcast(event: string, payload: unknown) {
  sockets.forEach((s) => s.emit({ event, payload, serverTime: new Date().toISOString() }));
}

// Server-authoritative live transaction stream broadcast over WebSocket
setInterval(() => {
  if (!store.liveStreamActive || sockets.size === 0) return;
  const { edge, notification } = store.ingestLiveTransaction();
  broadcast('tx:created', { edge });
  broadcast('metrics:updated', { metrics: store.getOverviewPayload().metrics });
  if (notification) {
    broadcast('notification:created', { notification });
  }
}, 4200);

interface AuthedRequest extends Request {
  session?: SessionInfo;
}

function extractBearer(req: Request): string | undefined {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  return undefined;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const token = extractBearer(req);
  const session = store.getSession(token);
  if (!session) {
    res.status(401).json({ error: 'Authentication required. Please sign in to access TRACE.' });
    return;
  }
  req.session = session;
  next();
}

function csvCell(val: string | number | boolean): string {
  const s = String(val);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

// ---------- Public Endpoints (Homepage & Auth) ----------
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    service: 'TRACE',
    accounts: store.nodes.length,
    transactions: store.edges.length,
    datasets: store.datasetBundles.size,
    activeModelId: store.activeModelId,
    activeDatasetId: store.activeDatasetId,
    liveClients: sockets.size,
  });
});

app.get('/api/public/stats', (_req: Request, res: Response) => {
  res.json(store.getPublicStats());
});

const registerSchema = z.object({
  name: z.string().min(2).max(80),
  email: z.string().email().max(120),
  password: z.string().min(8).max(128),
  role: z.enum(['Investigator', 'ML Researcher']).optional(),
});

app.post('/api/auth/register', (req: Request, res: Response) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a valid name, email, and password (at least 8 characters).' });
    return;
  }
  const result = store.registerUser(
    parsed.data.name,
    parsed.data.email,
    parsed.data.password,
    parsed.data.role,
  );
  if ('error' in result) {
    res.status(409).json({ error: result.error });
    return;
  }
  res.status(201).json(result);
});

const loginSchema = z.object({
  email: z.string().email().max(120),
  password: z.string().min(1).max(128),
});

app.post('/api/auth/login', (req: Request, res: Response) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid email and password are required.' });
    return;
  }
  const result = store.login(parsed.data.email, parsed.data.password);
  if (!result) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }
  res.json(result);
});

app.post('/api/auth/logout', (req: Request, res: Response) => {
  store.logout(extractBearer(req));
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res: Response) => {
  const s = req.session!;
  res.json({
    user: { id: s.userId, name: s.name, email: s.email, role: s.role },
  });
});

// ---------- Protected Dashboard APIs ----------
app.get('/api/state', requireAuth, (_req: Request, res: Response) => {
  const activeBundle = store.datasetBundles.get(store.activeDatasetId);
  res.json({
    environment:
      store.activeDatasetId === 'DS-SIM-DEFAULT'
        ? 'Simulated Research Sandbox'
        : 'Uploaded Dataset Workspace',
    activeModelId: store.activeModelId,
    activeDatasetId: store.activeDatasetId,
    activeDatasetName: activeBundle?.record.name ?? 'Core Simulated Ecosystem',
    datasets: store.listDatasets(),
    simulatorConfig: store.simulatorConfig,
    authConfigured: store.hasAnyUser(),
    needsAdminSetup: !store.hasAnyUser(),
    dataSource: activeBundle?.record.sourceLabel ?? 'simulated',
  });
});

app.get('/api/overview', requireAuth, (req: Request, res: Response) => {
  const hours = Number(req.query.hours ?? 0);
  res.json(store.getOverviewPayload(Number.isFinite(hours) && hours > 0 ? hours : undefined));
});

app.get('/api/notifications', requireAuth, (_req: Request, res: Response) => {
  res.json({ notifications: store.notifications });
});

app.post('/api/notifications/read-all', requireAuth, (_req: Request, res: Response) => {
  store.notifications.forEach((n) => (n.read = true));
  res.json({ ok: true });
});

app.get('/api/audit', requireAuth, (_req: Request, res: Response) => {
  res.json({ logs: store.auditLogs.slice(0, 80) });
});

// ---------- Live Stream Controls ----------
app.post('/api/stream/toggle', requireAuth, (req: Request, res: Response) => {
  const active = Boolean(req.body?.active);
  store.liveStreamActive = active;
  broadcast('stream:status', { liveStreamActive: active });
  res.json({ liveStreamActive: active });
});

app.post('/api/stream/burst', requireAuth, (req: AuthedRequest, res: Response) => {
  const s = req.session!;
  const count = Math.max(1, Math.min(8, Number(req.body?.count ?? 3)));
  const created = [];
  for (let i = 0; i < count; i++) {
    const { edge, notification } = store.ingestLiveTransaction();
    created.push(edge);
    broadcast('tx:created', { edge });
    if (notification) broadcast('notification:created', { notification });
  }
  broadcast('metrics:updated', { metrics: store.getOverviewPayload().metrics });
  store.addAudit(s.name, s.role, 'stream.burst', store.activeDatasetId, 'success', `Injected ${count} live simulated transactions.`);
  res.json({ created, metrics: store.getOverviewPayload().metrics });
});

// ---------- Dataset Management (CSV & JSON Upload, Preview, Activate, Delete, Export) ----------
app.get('/api/datasets', requireAuth, (_req: Request, res: Response) => {
  res.json({
    activeDatasetId: store.activeDatasetId,
    datasets: store.listDatasets(),
  });
});

app.get('/api/datasets/:id/preview', requireAuth, (req: Request, res: Response) => {
  const preview = store.getDatasetPreview(req.params.id);
  if (!preview) {
    res.status(404).json({ error: 'Dataset not found.' });
    return;
  }
  res.json(preview);
});

const uploadDatasetSchema = z.object({
  name: z.string().min(2).max(80),
  description: z.string().max(200).default(''),
  format: z.enum(['csv', 'json']),
  activate: z.boolean().default(true),
  records: z
    .array(
      z.object({
        source: z.string().min(1).max(48),
        target: z.string().min(1).max(48),
        amount: z.number().positive().max(1_000_000_000),
        timestamp: z.string().optional(),
        txType: z.enum(['wire', 'ach', 'swift', 'internal', 'crypto_bridge', 'trade_settlement']).optional(),
        currency: z.string().max(6).optional(),
        isSuspicious: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(1000),
});

app.post('/api/datasets/upload', requireAuth, (req: AuthedRequest, res: Response) => {
  const parsed = uploadDatasetSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid dataset payload. Provide a name, format, and at least one valid transaction.' });
    return;
  }
  const s = req.session!;
  const result = store.createDatasetFromUpload(
    parsed.data.name,
    parsed.data.description,
    parsed.data.format,
    parsed.data.records,
    s.name,
    s.role,
    parsed.data.activate,
  );
  broadcast('dataset:changed', { activeDatasetId: store.activeDatasetId, datasets: store.listDatasets() });
  broadcast('metrics:updated', { metrics: store.getOverviewPayload().metrics });
  res.status(201).json({
    ...result,
    activeDatasetId: store.activeDatasetId,
    datasets: store.listDatasets(),
    metrics: store.getOverviewPayload().metrics,
  });
});

app.post('/api/datasets/:id/activate', requireAuth, (req: AuthedRequest, res: Response) => {
  const s = req.session!;
  const activated = store.activateDataset(req.params.id, s.name, s.role);
  if (!activated) {
    res.status(404).json({ error: 'Dataset not found.' });
    return;
  }
  broadcast('dataset:changed', { activeDatasetId: store.activeDatasetId, datasets: store.listDatasets() });
  broadcast('metrics:updated', { metrics: store.getOverviewPayload().metrics });
  res.json({
    dataset: activated,
    activeDatasetId: store.activeDatasetId,
    metrics: store.getOverviewPayload().metrics,
  });
});

app.delete('/api/datasets/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  const s = req.session!;
  const out = store.deleteDataset(req.params.id, s.name, s.role);
  if (!out.ok) {
    res.status(400).json({ error: out.error });
    return;
  }
  broadcast('dataset:changed', { activeDatasetId: store.activeDatasetId, datasets: store.listDatasets() });
  broadcast('metrics:updated', { metrics: store.getOverviewPayload().metrics });
  res.json({
    ok: true,
    activeDatasetId: store.activeDatasetId,
    datasets: store.listDatasets(),
  });
});

app.get('/api/datasets/:id/export', requireAuth, (req: Request, res: Response) => {
  const bundle = store.datasetBundles.get(req.params.id);
  if (!bundle) {
    res.status(404).json({ error: 'Dataset not found.' });
    return;
  }
  const fmt = req.query.format === 'json' ? 'json' : 'csv';
  const safeName = bundle.record.id.toLowerCase();
  if (fmt === 'json') {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}.json"`);
    res.send(JSON.stringify({ metadata: bundle.record, accounts: bundle.nodes, transactions: bundle.edges }, null, 2));
    return;
  }
  const header = ['id', 'source', 'target', 'amount', 'currency', 'timestamp', 'txType', 'status', 'riskScore', 'patternTag'].join(',');
  const rows = bundle.edges.map((e) =>
    [e.id, e.source, e.target, e.amount, e.currency, e.timestamp, e.txType, e.status, e.riskScore, e.patternTag].map(csvCell).join(','),
  );
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${safeName}.csv"`);
  res.send([header, ...rows].join('\n'));
});

// ---------- Graph Explorer ----------
app.get('/api/graph', requireAuth, (req: Request, res: Response) => {
  const minRisk = Number(req.query.minRisk ?? 0);
  const accountType = typeof req.query.accountType === 'string' ? req.query.accountType : '';
  const communityId = req.query.communityId !== undefined && req.query.communityId !== '' ? Number(req.query.communityId) : null;
  const maxTimeMs = req.query.maxTimeMs !== undefined && req.query.maxTimeMs !== '' ? Number(req.query.maxTimeMs) : null;
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const focusAccount = typeof req.query.focusAccount === 'string' ? req.query.focusAccount.trim() : '';

  const allTimes = store.edges.map((e) => e.epochMs);
  const timeRange = {
    minMs: allTimes.length ? Math.min(...allTimes) : Date.now() - 86400_000,
    maxMs: allTimes.length ? Math.max(...allTimes) : Date.now(),
  };

  let nodes = store.nodes.filter((n) => {
    if (Number.isFinite(minRisk) && n.riskScore < minRisk) return false;
    if (accountType && accountType !== 'all' && n.accountType !== accountType) return false;
    if (communityId !== null && Number.isFinite(communityId) && n.communityId !== communityId) return false;
    if (search && !n.id.toLowerCase().includes(search) && !n.label.toLowerCase().includes(search)) return false;
    return true;
  });

  if (focusAccount) {
    const egoIds = new Set<string>([focusAccount]);
    store.edges.forEach((e) => {
      if (e.source === focusAccount) egoIds.add(e.target);
      if (e.target === focusAccount) egoIds.add(e.source);
    });
    nodes = store.nodes.filter((n) => egoIds.has(n.id));
  }

  if (nodes.length > 90 && !focusAccount) {
    nodes = [...nodes].sort((a, b) => b.riskScore - a.riskScore).slice(0, 90);
  }

  const nodeIds = new Set(nodes.map((n) => n.id));
  const edges = store.edges.filter((e) => {
    if (!nodeIds.has(e.source) || !nodeIds.has(e.target)) return false;
    if (maxTimeMs !== null && Number.isFinite(maxTimeMs) && e.epochMs > maxTimeMs) return false;
    return true;
  });

  res.json({
    nodes,
    edges,
    cycles: store.cycles.filter((c) => c.nodes.some((id) => nodeIds.has(id))),
    fanInHotspots: store.fanInHotspots.filter((h) => nodeIds.has(h.targetId)),
    communities: store.communities,
    timeRange,
  });
});

app.get('/api/accounts/:id', requireAuth, (req: Request, res: Response) => {
  const id = req.params.id;
  const account = store.nodes.find((n) => n.id === id);
  if (!account) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }
  const incoming = store.edges.filter((e) => e.target === id).sort((a, b) => b.epochMs - a.epochMs);
  const outgoing = store.edges.filter((e) => e.source === id).sort((a, b) => b.epochMs - a.epochMs);
  const peerIds = new Set([...incoming.map((e) => e.source), ...outgoing.map((e) => e.target)]);
  const neighbors = store.nodes.filter((n) => peerIds.has(n.id));
  const cases = store.cases.filter((c) => c.associatedAccounts.includes(id));

  res.json({
    account,
    incoming,
    outgoing,
    neighbors,
    cases,
    cycles: store.cycles.filter((c) => c.nodes.includes(id)),
  });
});

// ---------- Research Lab ----------
app.get('/api/models', requireAuth, (_req: Request, res: Response) => {
  res.json({
    activeModelId: store.activeModelId,
    activeDatasetId: store.activeDatasetId,
    models: Array.from(store.models.values()).map((m) => m.metrics),
    experiments: store.experiments,
  });
});

app.post('/api/models/activate', requireAuth, (req: AuthedRequest, res: Response) => {
  const modelId = req.body?.modelId as ModelId;
  if (!store.models.has(modelId)) {
    res.status(400).json({ error: 'Unknown model identifier.' });
    return;
  }
  const s = req.session!;
  store.activeModelId = modelId;
  store.applyActiveModelScores();
  store.addAudit(s.name, s.role, 'model.activate', modelId, 'success', `Switched live scoring pipeline to ${modelId}.`);
  store.persist();
  broadcast('metrics:updated', { metrics: store.getOverviewPayload().metrics });
  res.json({ activeModelId: modelId, metrics: store.getOverviewPayload().metrics });
});

const trainSchema = z.object({
  modelId: z.enum(['rule_based', 'isolation_forest', 'xgboost', 'static_gcn', 'temporal_gnn']),
  enabledFeatures: z.array(z.string()).optional(),
  hyperparameters: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
});

app.post('/api/models/train', requireAuth, (req: AuthedRequest, res: Response) => {
  const parsed = trainSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid training configuration.' });
    return;
  }
  const s = req.session!;
  const metrics = store.retrainSingleModel(
    parsed.data.modelId,
    parsed.data.enabledFeatures,
    parsed.data.hyperparameters,
  );
  store.addAudit(
    s.name,
    s.role,
    'model.train',
    parsed.data.modelId,
    'success',
    `Trained v${metrics.version} on ${store.activeDatasetId} (F1 ${metrics.f1.toFixed(3)}, PR-AUC ${metrics.prAuc.toFixed(3)}).`,
  );
  store.persist();
  res.json({ model: metrics });
});

const experimentSchema = z.object({
  code: z.enum(['A', 'B', 'C', 'D', 'E', 'F', 'ABLATION']),
});

app.post('/api/experiments/run', requireAuth, (req: AuthedRequest, res: Response) => {
  const parsed = experimentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid experiment code.' });
    return;
  }
  const s = req.session!;
  const run: ExperimentRun = runResearchExperiment(
    parsed.data.code,
    store.nodes,
    store.edges,
    store.cycles,
    store.simulatorConfig,
  );
  store.experiments.unshift(run);
  store.addAudit(
    s.name,
    s.role,
    'experiment.run',
    run.id,
    'success',
    `Completed Experiment ${run.experimentCode} on ${store.activeDatasetId}.`,
  );
  store.persist();
  res.json({ experiment: run });
});

app.get('/api/experiments/export', requireAuth, (_req: Request, res: Response) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="trace-research-results.json"');
  res.send(
    JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        activeDatasetId: store.activeDatasetId,
        activeModelId: store.activeModelId,
        models: Array.from(store.models.values()).map((m) => m.metrics),
        experiments: store.experiments,
      },
      null,
      2,
    ),
  );
});

app.get('/api/experiments/export.csv', requireAuth, (_req: Request, res: Response) => {
  const header = [
    'modelId',
    'modelName',
    'version',
    'family',
    'datasetId',
    'datasetHash',
    'labelSource',
    'sampleCount',
    'featureCount',
    'precision',
    'recall',
    'f1',
    'prAuc',
    'rocAuc',
    'fpr',
    'shiftF1',
    'leadTimeHours',
    'latencyMs',
    'brierScore',
    'ece',
    'tp',
    'fp',
    'fn',
    'tn',
    'trainedAt',
  ].join(',');
  const rows = Array.from(store.models.values()).map(({ metrics: m }) =>
    [
      m.modelId,
      m.modelName,
      m.version,
      m.family,
      store.activeDatasetId,
      m.datasetHash,
      m.labelSource ?? 'ground_truth',
      m.sampleCount,
      m.featureCount,
      m.precision,
      m.recall,
      m.f1,
      m.prAuc,
      m.rocAuc,
      m.fpr,
      m.shiftF1,
      m.leadTimeHours,
      m.latencyMs,
      m.brierScore,
      m.ece,
      m.confusionMatrix.tp,
      m.confusionMatrix.fp,
      m.confusionMatrix.fn,
      m.confusionMatrix.tn,
      m.trainedAt,
    ]
      .map(csvCell)
      .join(','),
  );
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="trace-research-benchmarks.csv"');
  res.send([header, ...rows].join('\n'));
});

// ---------- Early Warning ----------
app.get('/api/early-warning', requireAuth, (_req: Request, res: Response) => {
  res.json(store.getEarlyWarning());
});

app.get('/api/early-warning/export', requireAuth, (req: Request, res: Response) => {
  const ew = store.getEarlyWarning();
  const format = req.query.format === 'json' ? 'json' : 'csv';
  const kind = req.query.type === 'timeline' ? 'timeline' : 'signals';
  const activeBundle = store.datasetBundles.get(store.activeDatasetId);
  const datasetName = activeBundle?.record.name ?? store.activeDatasetId;
  const safeId = store.activeDatasetId.toLowerCase().replace(/[^a-z0-9_-]/g, '-');

  if (format === 'json') {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="trace-early-warning-${safeId}.json"`);
    res.send(
      JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          activeDatasetId: store.activeDatasetId,
          activeDatasetName: datasetName,
          timeline: ew.timeline,
          signals: ew.signals,
        },
        null,
        2,
      ),
    );
    return;
  }

  if (kind === 'timeline') {
    const header = [
      'windowIndex',
      'label',
      'timestamp',
      'isForecast',
      'observedRisk',
      'predictedRisk',
      'uncertaintyLow',
      'uncertaintyHigh',
      'velocityIndex',
      'concentrationIndex',
      'emergingCommunities',
      'activeCycles',
    ].join(',');
    const rows = ew.timeline.map((p) =>
      [
        p.windowIndex,
        p.label,
        p.timestamp,
        p.isForecast,
        p.observedRisk,
        p.predictedRisk,
        p.uncertaintyLow,
        p.uncertaintyHigh,
        p.velocityIndex,
        p.concentrationIndex,
        p.emergingCommunities,
        p.activeCycles,
      ]
        .map(csvCell)
        .join(','),
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="trace-early-warning-timeline-${safeId}.csv"`);
    res.send([header, ...rows].join('\n'));
    return;
  }

  const header = [
    'id',
    'title',
    'category',
    'isConfirmed',
    'predictedRisk',
    'observedRisk',
    'uncertainty',
    'leadTimeHours',
    'affectedAccounts',
    'detectedAt',
    'evidenceSummary',
  ].join(',');
  const rows = ew.signals.map((sig) =>
    [
      sig.id,
      sig.title,
      sig.category,
      sig.isConfirmed,
      sig.predictedRisk,
      sig.observedRisk,
      sig.uncertainty,
      sig.leadTimeHours,
      sig.affectedAccounts.join('|'),
      sig.detectedAt,
      sig.evidenceSummary,
    ]
      .map(csvCell)
      .join(','),
  );
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="trace-early-warning-signals-${safeId}.csv"`);
  res.send([header, ...rows].join('\n'));
});

// ---------- Explainable AI & Counterfactuals ----------
app.get('/api/explain/:accountId', requireAuth, (req: Request, res: Response) => {
  const modelId = typeof req.query.modelId === 'string' ? (req.query.modelId as ModelId) : undefined;
  const result = store.getExplanation(req.params.accountId, modelId);
  if (!result) {
    res.status(404).json({ error: 'Account not found for explanation.' });
    return;
  }
  res.json(result);
});

const cfSchema = z.object({
  accountId: z.string().min(1),
  modelId: z.enum(['rule_based', 'isolation_forest', 'xgboost', 'static_gcn', 'temporal_gnn']).optional(),
  removedFeatures: z.array(z.string()).default([]),
  removedEdgeIds: z.array(z.string()).default([]),
});

app.post('/api/explain/counterfactual', requireAuth, (req: Request, res: Response) => {
  const parsed = cfSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid counterfactual request.' });
    return;
  }
  const cf = store.getCounterfactual(
    parsed.data.accountId,
    parsed.data.removedFeatures,
    parsed.data.removedEdgeIds,
    parsed.data.modelId,
  );
  if (!cf) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }
  res.json(cf);
});

// ---------- Cases ----------
app.get('/api/cases', requireAuth, (req: Request, res: Response) => {
  const status = typeof req.query.status === 'string' ? req.query.status : '';
  const risk = typeof req.query.risk === 'string' ? req.query.risk : '';
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';

  const filtered = store.cases.filter((c) => {
    if (status && status !== 'all' && c.status !== status) return false;
    if (risk && risk !== 'all' && c.riskClassification !== risk) return false;
    if (
      q &&
      !c.id.toLowerCase().includes(q) &&
      !c.title.toLowerCase().includes(q) &&
      !c.associatedAccounts.some((a) => a.toLowerCase().includes(q)) &&
      !c.assignedInvestigator.toLowerCase().includes(q)
    ) {
      return false;
    }
    return true;
  });

  res.json({ cases: filtered });
});

app.get('/api/cases/export', requireAuth, (_req: Request, res: Response) => {
  const header = ['id', 'title', 'status', 'riskClassification', 'riskScore', 'patternType', 'assignedInvestigator', 'associatedAccounts', 'detectionTimestamp'].join(',');
  const rows = store.cases.map((c) =>
    [
      c.id,
      c.title,
      c.status,
      c.riskClassification,
      c.riskScore,
      c.patternType,
      c.assignedInvestigator,
      c.associatedAccounts.join('|'),
      c.detectionTimestamp,
    ].map(csvCell).join(','),
  );
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="trace-cases.csv"');
  res.send([header, ...rows].join('\n'));
});

const createCaseSchema = z.object({
  title: z.string().min(3).max(160),
  associatedAccounts: z.array(z.string()).min(1).max(20),
  transactionIds: z.array(z.string()).default([]),
  supportingEvidence: z.array(z.string()).default([]),
  patternType: z.enum(['normal', 'circular_flow', 'fan_in', 'layered_chain', 'rapid_passthrough', 'concentration_shift']).default('rapid_passthrough'),
  assignedInvestigator: z.string().max(80).default('Unassigned'),
});

app.post('/api/cases', requireAuth, (req: AuthedRequest, res: Response) => {
  const parsed = createCaseSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid case payload.' });
    return;
  }
  const s = req.session!;
  const accs = store.nodes.filter((n) => parsed.data.associatedAccounts.includes(n.id));
  const maxRisk = accs.length ? Math.max(...accs.map((a) => a.riskScore)) : 0.62;
  const avgUnc = accs.length ? accs.reduce((sum, a) => sum + a.uncertainty, 0) / accs.length : 0.08;

  const newCase: InvestigationCase = {
    id: `CASE-2026-${String(300 + store.cases.length)}`,
    title: parsed.data.title,
    riskClassification: scoreToRiskLevel(maxRisk),
    riskScore: Number(maxRisk.toFixed(3)),
    uncertainty: Number(avgUnc.toFixed(3)),
    associatedAccounts: parsed.data.associatedAccounts,
    transactionIds: parsed.data.transactionIds,
    detectionTimestamp: new Date().toISOString(),
    detectionModel: store.activeModelId,
    patternType: parsed.data.patternType,
    supportingEvidence:
      parsed.data.supportingEvidence.length > 0
        ? parsed.data.supportingEvidence
        : [`Opened manually by ${s.name} during investigation.`],
    assignedInvestigator: parsed.data.assignedInvestigator,
    status: 'New',
    notes: [],
    history: [
      {
        id: `HIS-${Date.now()}`,
        timestamp: new Date().toISOString(),
        actor: s.name,
        action: 'case.created',
        detail: `Case created from ${parsed.data.associatedAccounts[0]}.`,
      },
    ],
    source: store.activeDatasetId === 'DS-SIM-DEFAULT' ? 'simulated' : 'imported_csv',
  };
  store.cases.unshift(newCase);
  store.addAudit(s.name, s.role, 'case.create', newCase.id, 'success', `Opened case: ${newCase.title}.`);
  store.persist();
  broadcast('case:updated', { caseItem: newCase });
  res.status(201).json({ caseItem: newCase });
});

const patchCaseSchema = z.object({
  status: z.enum(['New', 'Under Review', 'Escalated', 'Resolved', 'Dismissed']).optional(),
  assignedInvestigator: z.string().min(1).max(80).optional(),
  note: z.string().min(1).max(2000).optional(),
});

app.patch('/api/cases/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  const c = store.cases.find((item) => item.id === req.params.id);
  if (!c) {
    res.status(404).json({ error: 'Case not found.' });
    return;
  }
  const parsed = patchCaseSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid case update.' });
    return;
  }
  const s = req.session!;
  if (parsed.data.status && parsed.data.status !== c.status) {
    const prev = c.status;
    c.status = parsed.data.status as CaseStatus;
    c.history.unshift({
      id: `HIS-${Date.now()}-S`,
      timestamp: new Date().toISOString(),
      actor: s.name,
      action: 'status.changed',
      detail: `Transitioned from ${prev} to ${c.status}.`,
    });
  }
  if (parsed.data.assignedInvestigator && parsed.data.assignedInvestigator !== c.assignedInvestigator) {
    c.assignedInvestigator = parsed.data.assignedInvestigator;
    c.history.unshift({
      id: `HIS-${Date.now()}-A`,
      timestamp: new Date().toISOString(),
      actor: s.name,
      action: 'investigator.assigned',
      detail: `Assigned to ${c.assignedInvestigator}.`,
    });
  }
  if (parsed.data.note) {
    c.notes.unshift({
      id: `NOTE-${Date.now()}`,
      author: s.name,
      role: s.role,
      createdAt: new Date().toISOString(),
      text: parsed.data.note.trim(),
    });
    c.history.unshift({
      id: `HIS-${Date.now()}-N`,
      timestamp: new Date().toISOString(),
      actor: s.name,
      action: 'note.added',
      detail: 'Added investigator review note.',
    });
  }
  store.addAudit(s.name, s.role, 'case.update', c.id, 'success', `Updated case ${c.id} (${c.status}).`);
  store.persist();
  broadcast('case:updated', { caseItem: c });
  res.json({ caseItem: c });
});

// ---------- Simulator ----------
const simSchema = z.object({
  seed: z.number().int().min(1).max(999999).default(4207),
  accountCount: z.number().int().min(40).max(180).default(96),
  institutionCount: z.number().int().min(3).max(8).default(6),
  density: z.number().int().min(1).max(5).default(3),
  volumeScale: z.number().min(0.4).max(3).default(1.0),
  distributionShift: z.boolean().default(false),
  scenarios: z.object({
    circular_flow: z.boolean(),
    fan_in: z.boolean(),
    layered_chain: z.boolean(),
    rapid_passthrough: z.boolean(),
    concentration_shift: z.boolean(),
  }),
});

app.post('/api/simulator/generate', requireAuth, (req: AuthedRequest, res: Response) => {
  const parsed = simSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid simulator configuration.' });
    return;
  }
  const s = req.session!;
  store.simulatorConfig = parsed.data;
  store.rebuildEcosystemAndModels(true);
  store.addAudit(
    s.name,
    s.role,
    'simulator.generate',
    'DS-SIM-DEFAULT',
    'success',
    `Generated ${store.nodes.length} accounts & ${store.edges.length} transactions (seed ${parsed.data.seed}).`,
  );
  store.persist();
  broadcast('dataset:changed', { activeDatasetId: store.activeDatasetId, datasets: store.listDatasets() });
  broadcast('metrics:updated', { metrics: store.getOverviewPayload().metrics });
  res.json({
    ok: true,
    activeDatasetId: store.activeDatasetId,
    datasets: store.listDatasets(),
    metrics: store.getOverviewPayload().metrics,
    config: store.simulatorConfig,
  });
});

// ---------- Active Dataset CSV Export ----------
app.get('/api/export/transactions.csv', requireAuth, (_req: Request, res: Response) => {
  const header = ['id', 'source', 'target', 'amount', 'currency', 'timestamp', 'txType', 'status', 'riskScore', 'patternTag', 'sourceLabel'].join(',');
  const rows = store.edges.slice(0, 800).map((e) =>
    [e.id, e.source, e.target, e.amount, e.currency, e.timestamp, e.txType, e.status, e.riskScore, e.patternTag, e.sourceLabel].map(csvCell).join(','),
  );
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="trace-transactions.csv"');
  res.send([header, ...rows].join('\n'));
});


export async function handleApi(url: URL, init: RequestInit = {}): Promise<globalThis.Response> {
  const method = (init.method ?? 'GET').toUpperCase();
  const parts = url.pathname.split('/');
  for (const route of routes) {
    const pattern = route.path.split('/');
    if (route.method !== method || pattern.length !== parts.length) continue;
    const params: Record<string, string> = {};
    if (!pattern.every((p, i) => (p.startsWith(':') ? ((params[p.slice(1)] = decodeURIComponent(parts[i])), true) : p === parts[i]))) continue;

    await new Promise((r) => setTimeout(r, 0)); // let loading states paint
    let status = 200;
    let body = '';
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const res: Response = {
      status(code) { status = code; return res; },
      json(data) { body = JSON.stringify(data); },
      send(data) { body = data; },
      setHeader(name, value) { headers[name] = value; },
    };
    const req: Request = {
      params,
      query: Object.fromEntries(url.searchParams),
      body: init.body ? JSON.parse(String(init.body)) : {},
      headers: Object.fromEntries(new Headers(init.headers)),
    };
    try {
      restoreSessions();
      let i = 0;
      const next = () => route.handlers[i++]?.(req, res, next);
      next();
      saveSessions();
    } catch (err) {
      console.error(err);
      status = 500;
      body = JSON.stringify({ error: 'Something went wrong while processing the request.' });
    }
    return new globalThis.Response(body, { status, headers });
  }
  return new globalThis.Response(JSON.stringify({ error: 'Not found.' }), { status: 404 });
}

export function installLocalApi() {
  const realFetch = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const url = new URL(input instanceof globalThis.Request ? input.url : String(input), window.location.origin);
    return url.origin === window.location.origin && url.pathname.startsWith('/api/')
      ? handleApi(url, init)
      : realFetch(input, init);
  };
}
