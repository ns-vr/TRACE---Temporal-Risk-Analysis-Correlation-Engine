import type {
  AccountNode,
  AppStateSummary,
  AuditLogEntry,
  AuthSession,
  CaseStatus,
  CounterfactualResult,
  DatasetPreviewPayload,
  DatasetRecord,
  EarlyWarningPoint,
  EarlyWarningSignal,
  ExperimentRun,
  ExplanationResult,
  GraphResponse,
  InvestigationCase,
  ModelId,
  ModelMetrics,
  NotificationItem,
  OverviewPayload,
  PatternType,
  PublicStats,
  SimulatorConfig,
  TransactionEdge,
  TransactionType,
} from '../shared/types.ts';

let memoryToken: string | null = null;
let onUnauthorizedHandler: (() => void) | null = null;

export function setAuthToken(token: string | null) {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export function setUnauthorizedHandler(fn: (() => void) | null) {
  onUnauthorizedHandler = fn;
}

async function request<T>(url: string, init?: RequestInit, skipAuthRedirect = false): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init?.headers as Record<string, string>) ?? {}),
  };
  if (memoryToken) {
    headers.Authorization = `Bearer ${memoryToken}`;
  }
  const res = await fetch(url, { ...init, headers });
  if (res.status === 401 && !skipAuthRedirect && onUnauthorizedHandler) {
    onUnauthorizedHandler();
  }
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const err = (await res.json()) as { error?: string };
      if (err?.error) msg = err.error;
    } catch {
      // ignore json parse failure
    }
    throw new Error(msg);
  }
  return (await res.json()) as T;
}

export async function downloadAuthenticatedFile(url: string, fallbackFilename: string): Promise<void> {
  const headers: Record<string, string> = {};
  if (memoryToken) headers.Authorization = `Bearer ${memoryToken}`;
  const res = await fetch(url, { headers });
  if (res.status === 401 && onUnauthorizedHandler) {
    onUnauthorizedHandler();
    throw new Error('Authentication required.');
  }
  if (!res.ok) {
    throw new Error(`Export failed (${res.status}).`);
  }
  const blob = await res.blob();
  const objUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objUrl;
  a.download = fallbackFilename;
  a.click();
  URL.revokeObjectURL(objUrl);
}

export const api = {
  // Public routes
  getPublicStats: () => request<PublicStats>('/api/public/stats', undefined, true),
  register: (name: string, email: string, password: string, role?: 'Investigator' | 'ML Researcher') =>
    request<AuthSession>(
      '/api/auth/register',
      { method: 'POST', body: JSON.stringify({ name, email, password, role }) },
      true,
    ),
  login: (email: string, password: string) =>
    request<AuthSession>(
      '/api/auth/login',
      { method: 'POST', body: JSON.stringify({ email, password }) },
      true,
    ),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }, true),
  getMe: () => request<{ user: AuthSession['user'] }>('/api/auth/me', undefined, true),

  // Protected workspace routes
  getState: () => request<AppStateSummary>('/api/state'),
  getOverview: (hours?: number) =>
    request<OverviewPayload>(hours ? `/api/overview?hours=${hours}` : '/api/overview'),
  getNotifications: () => request<{ notifications: NotificationItem[] }>('/api/notifications'),
  markAllNotificationsRead: () =>
    request<{ ok: boolean }>('/api/notifications/read-all', { method: 'POST' }),
  getAuditLogs: () => request<{ logs: AuditLogEntry[] }>('/api/audit'),

  toggleStream: (active: boolean) =>
    request<{ liveStreamActive: boolean }>('/api/stream/toggle', {
      method: 'POST',
      body: JSON.stringify({ active }),
    }),
  burstTransactions: (count = 3) =>
    request<{ created: TransactionEdge[]; metrics: OverviewPayload['metrics'] }>('/api/stream/burst', {
      method: 'POST',
      body: JSON.stringify({ count }),
    }),

  // Datasets CRUD
  listDatasets: () => request<{ activeDatasetId: string; datasets: DatasetRecord[] }>('/api/datasets'),
  previewDataset: (id: string) => request<DatasetPreviewPayload>(`/api/datasets/${encodeURIComponent(id)}/preview`),
  uploadDataset: (body: {
    name: string;
    description: string;
    format: 'csv' | 'json';
    activate: boolean;
    records: Array<{
      source: string;
      target: string;
      amount: number;
      timestamp?: string;
      txType?: TransactionType;
      currency?: string;
      isSuspicious?: boolean;
    }>;
  }) =>
    request<{
      dataset: DatasetRecord;
      ingestedCount: number;
      newAccounts: number;
      flaggedCount: number;
      createdCases: InvestigationCase[];
      activeDatasetId: string;
      datasets: DatasetRecord[];
      metrics: OverviewPayload['metrics'];
    }>('/api/datasets/upload', { method: 'POST', body: JSON.stringify(body) }),
  activateDataset: (id: string) =>
    request<{ dataset: DatasetRecord; activeDatasetId: string; metrics: OverviewPayload['metrics'] }>(
      `/api/datasets/${encodeURIComponent(id)}/activate`,
      { method: 'POST' },
    ),
  deleteDataset: (id: string) =>
    request<{ ok: boolean; activeDatasetId: string; datasets: DatasetRecord[] }>(
      `/api/datasets/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
    ),

  // Graph & accounts
  getGraph: (params?: {
    minRisk?: number;
    accountType?: string;
    communityId?: number | null;
    maxTimeMs?: number | null;
    search?: string;
    focusAccount?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params?.minRisk !== undefined && params.minRisk > 0) qs.set('minRisk', String(params.minRisk));
    if (params?.accountType && params.accountType !== 'all') qs.set('accountType', params.accountType);
    if (params?.communityId !== undefined && params.communityId !== null) qs.set('communityId', String(params.communityId));
    if (params?.maxTimeMs !== undefined && params.maxTimeMs !== null) qs.set('maxTimeMs', String(params.maxTimeMs));
    if (params?.search) qs.set('search', params.search);
    if (params?.focusAccount) qs.set('focusAccount', params.focusAccount);
    const str = qs.toString();
    return request<GraphResponse>(str ? `/api/graph?${str}` : '/api/graph');
  },

  getAccountDetail: (id: string) =>
    request<{
      account: AccountNode;
      incoming: TransactionEdge[];
      outgoing: TransactionEdge[];
      neighbors: AccountNode[];
      cases: InvestigationCase[];
      cycles: Array<{ id: string; nodes: string[]; edgeIds: string[]; totalAmount: number }>;
    }>(`/api/accounts/${encodeURIComponent(id)}`),

  // Research Lab
  getModels: () =>
    request<{
      activeModelId: ModelId;
      activeDatasetId: string;
      models: ModelMetrics[];
      experiments: ExperimentRun[];
    }>('/api/models'),

  activateModel: (modelId: ModelId) =>
    request<{ activeModelId: ModelId; metrics: OverviewPayload['metrics'] }>('/api/models/activate', {
      method: 'POST',
      body: JSON.stringify({ modelId }),
    }),

  trainModel: (body: {
    modelId: ModelId;
    enabledFeatures?: string[];
    hyperparameters?: Record<string, string | number | boolean>;
  }) =>
    request<{ model: ModelMetrics }>('/api/models/train', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  runExperiment: (code: ExperimentRun['experimentCode']) =>
    request<{ experiment: ExperimentRun }>('/api/experiments/run', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),

  // Early Warning & Explainability
  getEarlyWarning: () =>
    request<{ timeline: EarlyWarningPoint[]; signals: EarlyWarningSignal[] }>('/api/early-warning'),

  getExplanation: (accountId: string, modelId?: ModelId) =>
    request<ExplanationResult>(
      modelId
        ? `/api/explain/${encodeURIComponent(accountId)}?modelId=${modelId}`
        : `/api/explain/${encodeURIComponent(accountId)}`,
    ),

  runCounterfactual: (body: {
    accountId: string;
    modelId?: ModelId;
    removedFeatures: string[];
    removedEdgeIds: string[];
  }) =>
    request<CounterfactualResult>('/api/explain/counterfactual', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  // Cases
  getCases: (params?: { status?: string; risk?: string; q?: string }) => {
    const qs = new URLSearchParams();
    if (params?.status && params.status !== 'all') qs.set('status', params.status);
    if (params?.risk && params.risk !== 'all') qs.set('risk', params.risk);
    if (params?.q) qs.set('q', params.q);
    const str = qs.toString();
    return request<{ cases: InvestigationCase[] }>(str ? `/api/cases?${str}` : '/api/cases');
  },

  createCase: (body: {
    title: string;
    associatedAccounts: string[];
    transactionIds?: string[];
    supportingEvidence?: string[];
    patternType?: PatternType;
    assignedInvestigator?: string;
  }) =>
    request<{ caseItem: InvestigationCase }>('/api/cases', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateCase: (
    id: string,
    body: { status?: CaseStatus; assignedInvestigator?: string; note?: string },
  ) =>
    request<{ caseItem: InvestigationCase }>(`/api/cases/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  generateEcosystem: (config: SimulatorConfig) =>
    request<{
      ok: boolean;
      activeDatasetId: string;
      datasets: DatasetRecord[];
      metrics: OverviewPayload['metrics'];
      config: SimulatorConfig;
    }>('/api/simulator/generate', { method: 'POST', body: JSON.stringify(config) }),
};
