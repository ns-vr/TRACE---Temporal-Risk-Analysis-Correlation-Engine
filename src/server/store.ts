import { crypto, Buffer } from './browserCrypto.ts';
import type {
  AccountNode,
  AccountType,
  AuditLogEntry,
  CaseStatus,
  DataSourceLabel,
  DatasetPreviewPayload,
  DatasetRecord,
  ExperimentRun,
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
  UserRole,
} from '../shared/types.ts';
import {
  DEFAULT_SIMULATOR_CONFIG,
  generateEcosystem,
  mulberry32,
  recomputeGraphAnalytics,
  scoreToRiskLevel,
} from './ecosystem.ts';
import {
  buildEarlyWarningData,
  explainAccount,
  runCounterfactual,
  runResearchExperiment,
  trainAndEvaluateModel,
  type TrainedModelArtifact,
} from './mlEngine.ts';

const STORE_KEY = 'trace-store-v1';
const DEFAULT_DATASET_ID = 'DS-SIM-DEFAULT';

interface StoredUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  salt: string;
  passwordHash: string;
  createdAt: string;
}

interface StoredDatasetBundle {
  record: DatasetRecord;
  nodes: AccountNode[];
  edges: TransactionEdge[];
}

interface PersistedData {
  simulatorConfig: SimulatorConfig;
  activeModelId: ModelId;
  activeDatasetId: string;
  datasets: StoredDatasetBundle[];
  cases: InvestigationCase[];
  experiments: ExperimentRun[];
  auditLogs: AuditLogEntry[];
  users: StoredUser[];
  adminUser?: StoredUser; // legacy migration
}

export interface SessionInfo {
  userId: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt: number;
}

const ALL_MODELS: ModelId[] = [
  'rule_based',
  'isolation_forest',
  'xgboost',
  'static_gcn',
  'temporal_gnn',
];

export function hashPassword(password: string, salt?: string): { salt: string; hash: string } {
  const actualSalt = salt ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, actualSalt, 64).toString('hex');
  return { salt: actualSalt, hash: derived };
}

export function verifyPassword(password: string, salt: string, expectedHex: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export interface RawUploadRecord {
  source: string;
  target: string;
  amount: number;
  timestamp?: string;
  txType?: TransactionType;
  currency?: string;
  isSuspicious?: boolean;
}

export class TraceStore {
  public simulatorConfig: SimulatorConfig = {
    ...DEFAULT_SIMULATOR_CONFIG,
    scenarios: { ...DEFAULT_SIMULATOR_CONFIG.scenarios },
  };
  public activeModelId: ModelId = 'temporal_gnn';
  public activeDatasetId: string = DEFAULT_DATASET_ID;
  public datasetBundles = new Map<string, StoredDatasetBundle>();

  public nodes: AccountNode[] = [];
  public edges: TransactionEdge[] = [];
  public cycles: Array<{ id: string; nodes: string[]; edgeIds: string[]; totalAmount: number }> = [];
  public fanInHotspots: Array<{ targetId: string; sourceCount: number; totalAmount: number }> = [];
  public communities: Array<{ id: number; nodeCount: number; avgRisk: number; suspiciousCount: number }> = [];
  public models = new Map<ModelId, TrainedModelArtifact>();
  public experiments: ExperimentRun[] = [];
  public cases: InvestigationCase[] = [];
  public notifications: NotificationItem[] = [];
  public auditLogs: AuditLogEntry[] = [];
  public users: StoredUser[] = [];
  public sessions = new Map<string, SessionInfo>();
  public liveStreamActive = true;
  private liveSeq = 1;
  private liveRng = mulberry32(8841);

  constructor() {
    this.loadPersistedMetadata();
    if (!this.datasetBundles.has(DEFAULT_DATASET_ID)) {
      this.rebuildDefaultSimulatedBundle();
    }
    if (!this.datasetBundles.has(this.activeDatasetId)) {
      this.activeDatasetId = DEFAULT_DATASET_ID;
    }
    this.loadActiveDatasetIntoMemory(false);
    if (this.cases.length === 0) {
      this.seedInitialCasesFromGraph();
    }
    if (this.experiments.length === 0) {
      this.experiments = [
        runResearchExperiment('A', this.nodes, this.edges, this.cycles, this.simulatorConfig),
        runResearchExperiment('E', this.nodes, this.edges, this.cycles, this.simulatorConfig),
      ];
    }
    this.seedInitialNotifications();
    this.persist();
  }

  private loadPersistedMetadata() {
    try {
            const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<PersistedData>;
      if (parsed.simulatorConfig) this.simulatorConfig = parsed.simulatorConfig;
      if (parsed.activeModelId && ALL_MODELS.includes(parsed.activeModelId)) {
        this.activeModelId = parsed.activeModelId;
      }
      if (parsed.activeDatasetId) this.activeDatasetId = parsed.activeDatasetId;
      if (Array.isArray(parsed.datasets)) {
        for (const b of parsed.datasets) {
          if (b?.record?.id && Array.isArray(b.nodes) && Array.isArray(b.edges)) {
            this.datasetBundles.set(b.record.id, b);
          }
        }
      }
      if (Array.isArray(parsed.cases)) this.cases = parsed.cases;
      if (Array.isArray(parsed.experiments)) this.experiments = parsed.experiments;
      if (Array.isArray(parsed.auditLogs)) this.auditLogs = parsed.auditLogs.slice(0, 120);
      if (Array.isArray(parsed.users)) {
        this.users = parsed.users.filter((u) => u && u.email && u.salt && u.passwordHash);
      } else if (parsed.adminUser && parsed.adminUser.passwordHash && parsed.adminUser.salt) {
        this.users = [parsed.adminUser];
      }
    } catch {
      // Safe clean start if persisted file is corrupted
    }
  }

  public persist() {
    try {
      const payload: PersistedData = {
        simulatorConfig: this.simulatorConfig,
        activeModelId: this.activeModelId,
        activeDatasetId: this.activeDatasetId,
        datasets: Array.from(this.datasetBundles.values()).slice(0, 20),
        cases: this.cases.slice(0, 200),
        experiments: this.experiments.slice(0, 50),
        auditLogs: this.auditLogs.slice(0, 150),
        users: this.users.slice(0, 100),
      };
      localStorage.setItem(STORE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore write failures on read-only environments
    }
  }

  public addAudit(
    actor: string,
    role: UserRole,
    action: string,
    resource: string,
    outcome: 'success' | 'rejected',
    detail: string,
  ) {
    this.auditLogs.unshift({
      id: `AUD-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      timestamp: new Date().toISOString(),
      actor,
      role,
      action,
      resource,
      outcome,
      detail,
    });
    if (this.auditLogs.length > 150) this.auditLogs.length = 150;
  }

  // ---------- Multi-User Authentication ----------
  public hasAnyUser(): boolean {
    return this.users.length > 0;
  }

  public registerUser(
    name: string,
    email: string,
    password: string,
    requestedRole?: 'Investigator' | 'ML Researcher',
  ): { token: string; user: { id: string; name: string; email: string; role: UserRole } } | { error: string } {
    const normEmail = email.trim().toLowerCase();
    if (this.users.some((u) => u.email === normEmail)) {
      return { error: 'An account with this email is already registered.' };
    }
    // First registered user becomes Admin; subsequent registrations get Investigator or ML Researcher (no privilege escalation)
    const isFirst = this.users.length === 0;
    const role: UserRole = isFirst ? 'Admin' : requestedRole === 'ML Researcher' ? 'ML Researcher' : 'Investigator';
    const { salt, hash } = hashPassword(password);
    const user: StoredUser = {
      id: `USR-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      name: name.trim(),
      email: normEmail,
      role,
      salt,
      passwordHash: hash,
      createdAt: new Date().toISOString(),
    };
    this.users.push(user);
    const token = crypto.randomBytes(28).toString('hex');
    this.sessions.set(token, {
      userId: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      createdAt: Date.now(),
    });
    this.addAudit(user.name, user.role, 'auth.register', 'users', 'success', `Registered account (${role}).`);
    this.persist();
    return { token, user: { id: user.id, name: user.name, email: user.email, role: user.role } };
  }

  public login(
    email: string,
    password: string,
  ): { token: string; user: { id: string; name: string; email: string; role: UserRole } } | null {
    const normEmail = email.trim().toLowerCase();
    const user = this.users.find((u) => u.email === normEmail);
    if (!user) {
      this.addAudit(normEmail || 'unknown', 'Investigator', 'auth.login', 'auth', 'rejected', 'Unknown email login attempt.');
      return null;
    }
    if (!verifyPassword(password, user.salt, user.passwordHash)) {
      this.addAudit(normEmail, user.role, 'auth.login', 'auth', 'rejected', 'Invalid password attempt.');
      return null;
    }
    const token = crypto.randomBytes(28).toString('hex');
    this.sessions.set(token, {
      userId: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      createdAt: Date.now(),
    });
    this.addAudit(user.name, user.role, 'auth.login', 'auth', 'success', 'Authenticated session started.');
    return { token, user: { id: user.id, name: user.name, email: user.email, role: user.role } };
  }

  public getSession(token?: string): SessionInfo | null {
    if (!token) return null;
    const s = this.sessions.get(token);
    if (!s) return null;
    if (Date.now() - s.createdAt > 12 * 3600_000) {
      this.sessions.delete(token);
      return null;
    }
    return s;
  }

  public logout(token?: string) {
    if (!token) return;
    const s = this.sessions.get(token);
    if (s) {
      this.addAudit(s.name, s.role, 'auth.logout', 'auth', 'success', 'Session revoked.');
      this.sessions.delete(token);
    }
  }

  // ---------- Dataset Registry ----------
  private rebuildDefaultSimulatedBundle() {
    const eco = generateEcosystem(this.simulatorConfig, 'simulated');
    const totalVol = Math.round(eco.edges.reduce((s, e) => s + e.amount, 0));
    const record: DatasetRecord = {
      id: DEFAULT_DATASET_ID,
      name: 'Core Simulated Ecosystem',
      format: 'simulated',
      sourceLabel: 'simulated',
      accountCount: eco.nodes.length,
      transactionCount: eco.edges.length,
      totalVolumeUsd: totalVol,
      hasGroundTruthLabels: true,
      createdAt: new Date().toISOString(),
      createdBy: 'TRACE Simulator',
      description: `Seed ${this.simulatorConfig.seed} · Multi-institution network with controlled AML motifs.`,
      isDefault: true,
    };
    this.datasetBundles.set(DEFAULT_DATASET_ID, {
      record,
      nodes: eco.nodes,
      edges: eco.edges,
    });
  }

  public listDatasets(): DatasetRecord[] {
    return Array.from(this.datasetBundles.values())
      .map((b) => b.record)
      .sort((a, b) => (a.isDefault ? -1 : b.isDefault ? 1 : b.createdAt.localeCompare(a.createdAt)));
  }

  public getDatasetPreview(datasetId: string): DatasetPreviewPayload | null {
    const bundle = this.datasetBundles.get(datasetId);
    if (!bundle) return null;
    return {
      dataset: bundle.record,
      sampleAccounts: bundle.nodes.slice(0, 12),
      sampleTransactions: bundle.edges.slice(0, 15),
    };
  }

  public loadActiveDatasetIntoMemory(resetCases = false) {
    const bundle = this.datasetBundles.get(this.activeDatasetId) ?? this.datasetBundles.get(DEFAULT_DATASET_ID);
    if (!bundle) return;
    // Deep-clone so active mutations/live stream don't corrupt raw dataset snapshot
    const clonedNodes: AccountNode[] = bundle.nodes.map((n) => ({ ...n }));
    const clonedEdges: TransactionEdge[] = bundle.edges.map((e) => ({ ...e }));
    const analytics = recomputeGraphAnalytics(clonedNodes, clonedEdges);
    this.nodes = analytics.nodes;
    this.edges = analytics.edges;
    this.cycles = analytics.cycles;
    this.fanInHotspots = analytics.fanInHotspots;
    this.communities = analytics.communities;
    this.retrainAllModels();
    this.applyActiveModelScores();
    if (resetCases) {
      this.cases = [];
      this.seedInitialCasesFromGraph();
      this.seedInitialNotifications();
    }
  }

  public activateDataset(datasetId: string, actor: string, role: UserRole): DatasetRecord | null {
    const bundle = this.datasetBundles.get(datasetId);
    if (!bundle) return null;
    this.activeDatasetId = datasetId;
    this.loadActiveDatasetIntoMemory(false);
    this.addAudit(actor, role, 'dataset.activate', datasetId, 'success', `Switched active workspace dataset to ${bundle.record.name}.`);
    this.persist();
    return bundle.record;
  }

  public createDatasetFromUpload(
    name: string,
    description: string,
    format: 'csv' | 'json',
    records: RawUploadRecord[],
    actor: string,
    role: UserRole,
    activateImmediately = true,
  ): {
    dataset: DatasetRecord;
    ingestedCount: number;
    newAccounts: number;
    flaggedCount: number;
    createdCases: InvestigationCase[];
  } {
    const id = `DS-${format.toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const nodeMap = new Map<string, AccountNode>();
    const edges: TransactionEdge[] = [];

    const ensureNode = (accId: string, suspFlag: boolean): AccountNode => {
      const cleanId = accId.trim().slice(0, 48);
      let existing = nodeMap.get(cleanId);
      if (!existing) {
        existing = {
          id: cleanId,
          label: cleanId,
          accountType: cleanId.toLowerCase().includes('bank') ? 'institution' : 'business',
          institution: `Dataset: ${name.slice(0, 28)}`,
          jurisdiction: 'INTL',
          communityId: 0,
          createdAt: new Date().toISOString(),
          inVolume: 0,
          outVolume: 0,
          txCount: 0,
          degree: 0,
          inDegree: 0,
          outDegree: 0,
          velocityScore: 0,
          concentrationRatio: 0,
          passThroughRatio: 0,
          riskScore: 0.12,
          uncertainty: 0.08,
          riskLevel: 'low',
          isGroundTruthSuspicious: suspFlag,
          patternTag: suspFlag ? 'concentration_shift' : 'normal',
          source: 'imported_csv',
        };
        nodeMap.set(cleanId, existing);
      } else if (suspFlag) {
        existing.isGroundTruthSuspicious = true;
      }
      return existing;
    };

    records.forEach((rec, idx) => {
      if (!rec.source || !rec.target || rec.source === rec.target || !Number.isFinite(rec.amount) || rec.amount <= 0) {
        return;
      }
      const susp = Boolean(rec.isSuspicious);
      const s = ensureNode(rec.source, susp);
      const t = ensureNode(rec.target, susp);
      const parsedTs = rec.timestamp && !Number.isNaN(Date.parse(rec.timestamp))
        ? Date.parse(rec.timestamp)
        : Date.now() - (records.length - idx) * 1200_000;
      edges.push({
        id: `TX-${id.slice(-4)}-${String(idx + 1).padStart(4, '0')}`,
        source: s.id,
        target: t.id,
        amount: Math.round(rec.amount * 100) / 100,
        currency: (rec.currency || 'USD').slice(0, 6).toUpperCase(),
        timestamp: new Date(parsedTs).toISOString(),
        epochMs: parsedTs,
        txType: rec.txType || 'wire',
        status: susp ? 'flagged' : 'completed',
        riskScore: 0.12,
        uncertainty: 0.08,
        isSuspicious: susp,
        patternTag: susp ? 'concentration_shift' : 'normal',
        sourceLabel: 'imported_csv',
      });
    });

    const nodes = Array.from(nodeMap.values());
    const hasGroundTruthLabels = nodes.filter((n) => n.isGroundTruthSuspicious).length >= 2;
    const totalVolumeUsd = Math.round(edges.reduce((s, e) => s + e.amount, 0));

    const record: DatasetRecord = {
      id,
      name: name.trim().slice(0, 80),
      format,
      sourceLabel: 'imported_csv',
      accountCount: nodes.length,
      transactionCount: edges.length,
      totalVolumeUsd,
      hasGroundTruthLabels,
      createdAt: new Date().toISOString(),
      createdBy: actor,
      description: description.trim().slice(0, 200) || `Uploaded ${format.toUpperCase()} dataset with ${edges.length} transactions.`,
    };

    this.datasetBundles.set(id, { record, nodes, edges });
    if (activateImmediately) {
      this.activeDatasetId = id;
      this.loadActiveDatasetIntoMemory(false);
    }

    const flagged = this.edges.filter((e) => e.riskScore >= 0.56);
    const createdCases: InvestigationCase[] = [];
    if (activateImmediately && flagged.length > 0) {
      const top = [...flagged].sort((a, b) => b.riskScore - a.riskScore)[0];
      const newCase: InvestigationCase = {
        id: `CASE-2026-${String(300 + this.cases.length)}`,
        title: `${record.name} — Flagged Flow (${top.source} → ${top.target})`,
        riskClassification: scoreToRiskLevel(top.riskScore),
        riskScore: top.riskScore,
        uncertainty: top.uncertainty,
        associatedAccounts: Array.from(new Set(flagged.flatMap((e) => [e.source, e.target]))).slice(0, 6),
        transactionIds: flagged.map((e) => e.id).slice(0, 12),
        detectionTimestamp: new Date().toISOString(),
        detectionModel: this.activeModelId,
        patternType: 'concentration_shift',
        supportingEvidence: [
          `Detected across ${flagged.length} elevated-risk transactions in ${record.name}.`,
          `Scored by ${this.activeModelId}.`,
        ],
        assignedInvestigator: 'Unassigned',
        status: 'New',
        notes: [],
        history: [
          {
            id: `HIS-${Date.now()}`,
            timestamp: new Date().toISOString(),
            actor,
            action: 'dataset.uploaded',
            detail: `Ingested ${edges.length} ${format.toUpperCase()} transfers into ${id}.`,
          },
        ],
        source: 'imported_csv',
      };
      this.cases.unshift(newCase);
      createdCases.push(newCase);
    }

    this.addAudit(
      actor,
      role,
      'dataset.upload',
      id,
      'success',
      `Created dataset "${record.name}" (${edges.length} transfers, ${nodes.length} accounts, ${format.toUpperCase()}).`,
    );
    this.persist();

    return {
      dataset: record,
      ingestedCount: edges.length,
      newAccounts: nodes.length,
      flaggedCount: flagged.length,
      createdCases,
    };
  }

  public deleteDataset(datasetId: string, actor: string, role: UserRole): { ok: boolean; error?: string } {
    if (datasetId === DEFAULT_DATASET_ID) {
      return { ok: false, error: 'The built-in simulated baseline dataset cannot be deleted.' };
    }
    const existing = this.datasetBundles.get(datasetId);
    if (!existing) {
      return { ok: false, error: 'Dataset not found.' };
    }
    this.datasetBundles.delete(datasetId);
    if (this.activeDatasetId === datasetId) {
      this.activeDatasetId = DEFAULT_DATASET_ID;
      this.loadActiveDatasetIntoMemory(false);
    }
    this.addAudit(actor, role, 'dataset.delete', datasetId, 'success', `Deleted dataset "${existing.record.name}".`);
    this.persist();
    return { ok: true };
  }

  public rebuildEcosystemAndModels(resetCases = true) {
    this.rebuildDefaultSimulatedBundle();
    this.activeDatasetId = DEFAULT_DATASET_ID;
    this.loadActiveDatasetIntoMemory(resetCases);
    this.persist();
  }

  public retrainAllModels() {
    for (const modelId of ALL_MODELS) {
      const artifact = trainAndEvaluateModel(modelId, this.nodes, this.edges, this.cycles, {
        seed: this.simulatorConfig.seed,
      });
      this.models.set(modelId, artifact);
    }
  }

  public retrainSingleModel(
    modelId: ModelId,
    enabledFeatures?: string[],
    hyperparameters?: Record<string, string | number | boolean>,
  ): ModelMetrics {
    const artifact = trainAndEvaluateModel(modelId, this.nodes, this.edges, this.cycles, {
      seed: this.simulatorConfig.seed,
      enabledFeatures: enabledFeatures as Array<keyof Omit<import('../shared/types.ts').NodeFeatures, 'nodeId'>>,
      hyperparameters,
    });
    this.models.set(modelId, artifact);
    if (modelId === this.activeModelId) {
      this.applyActiveModelScores();
    }
    return artifact.metrics;
  }

  public applyActiveModelScores() {
    const active = this.models.get(this.activeModelId) ?? this.models.get('temporal_gnn');
    if (!active) return;

    for (const n of this.nodes) {
      const s = active.scoresByNode[n.id] ?? 0.1;
      const u = active.uncertaintyByNode[n.id] ?? 0.05;
      n.riskScore = s;
      n.uncertainty = u;
      n.riskLevel = scoreToRiskLevel(s);
    }

    const nodeMap = new Map(this.nodes.map((n) => [n.id, n]));
    for (const e of this.edges) {
      const sNode = nodeMap.get(e.source);
      const tNode = nodeMap.get(e.target);
      const base = Math.max(sNode?.riskScore ?? 0, tNode?.riskScore ?? 0);
      const cycBoost = e.cycleId ? 0.12 : 0;
      const rapidBoost = e.latencyHours !== undefined && e.latencyHours <= 1.2 ? 0.08 : 0;
      e.riskScore = Number(Math.min(0.99, Math.max(0.02, base * 0.85 + cycBoost + rapidBoost)).toFixed(4));
      e.uncertainty = Number((((sNode?.uncertainty ?? 0.05) + (tNode?.uncertainty ?? 0.05)) / 2).toFixed(4));
    }

    const commMap = new Map<number, { nodeCount: number; riskSum: number; suspiciousCount: number }>();
    for (const n of this.nodes) {
      if (!commMap.has(n.communityId)) commMap.set(n.communityId, { nodeCount: 0, riskSum: 0, suspiciousCount: 0 });
      const c = commMap.get(n.communityId)!;
      c.nodeCount += 1;
      c.riskSum += n.riskScore;
      if (n.riskScore >= 0.58) c.suspiciousCount += 1;
    }
    this.communities = Array.from(commMap.entries())
      .map(([id, c]) => ({
        id,
        nodeCount: c.nodeCount,
        avgRisk: Number((c.riskSum / Math.max(1, c.nodeCount)).toFixed(3)),
        suspiciousCount: c.suspiciousCount,
      }))
      .sort((a, b) => b.avgRisk - a.avgRisk);
  }

  private seedInitialCasesFromGraph() {
    const investigators = ['Dr. Elena Vance', 'Marcus Lindqvist', 'Priya Patel', 'Unassigned'];
    const statuses: CaseStatus[] = ['New', 'Under Review', 'Escalated', 'Under Review', 'New'];
    const created: InvestigationCase[] = [];

    this.cycles.slice(0, 2).forEach((c, idx) => {
      const members = this.nodes.filter((n) => c.nodes.includes(n.id));
      const maxRisk = Math.max(...members.map((m) => m.riskScore), 0.72);
      const avgUnc = members.reduce((s, m) => s + m.uncertainty, 0) / Math.max(1, members.length);
      created.push({
        id: `CASE-2026-${String(101 + idx)}`,
        title: `Circular Flow Cluster (${c.id}) — $${Math.round(c.totalAmount).toLocaleString()}`,
        riskClassification: scoreToRiskLevel(maxRisk),
        riskScore: Number(maxRisk.toFixed(3)),
        uncertainty: Number(avgUnc.toFixed(3)),
        associatedAccounts: c.nodes,
        transactionIds: c.edgeIds,
        detectionTimestamp: new Date(Date.now() - (idx + 1) * 5 * 3600_000).toISOString(),
        detectionModel: this.activeModelId,
        patternType: 'circular_flow',
        supportingEvidence: [
          `Closed ${c.nodes.length}-node transfer ring detected via bounded DFS cycle scan.`,
          `Total loop volume of $${Math.round(c.totalAmount).toLocaleString()} with compressed hop latency.`,
          `Flagged by ${this.activeModelId} above elevated risk threshold.`,
        ],
        assignedInvestigator: investigators[idx % investigators.length],
        status: statuses[idx % statuses.length],
        notes: [
          {
            id: `NOTE-${idx + 1}`,
            author: 'Dr. Elena Vance',
            role: 'Lead Analyst',
            createdAt: new Date(Date.now() - (idx + 1) * 2 * 3600_000).toISOString(),
            text: 'Counterparty records requested from correspondent clearing desk. Holding escalation pending beneficial ownership review.',
          },
        ],
        history: [
          {
            id: `HIS-${idx + 1}A`,
            timestamp: new Date(Date.now() - (idx + 1) * 5 * 3600_000).toISOString(),
            actor: 'TRACE Pipeline',
            action: 'case.created',
            detail: `Auto-generated from ${c.id} motif detection.`,
          },
        ],
        source: 'simulated',
      });
    });

    if (this.fanInHotspots.length > 0) {
      const hs = this.fanInHotspots[0];
      const targetNode = this.nodes.find((n) => n.id === hs.targetId);
      const feeders = Array.from(
        new Set(this.edges.filter((e) => e.target === hs.targetId).map((e) => e.source)),
      ).slice(0, 6);
      const txIds = this.edges.filter((e) => e.target === hs.targetId).map((e) => e.id).slice(0, 10);
      const score = targetNode?.riskScore ?? 0.74;
      created.push({
        id: 'CASE-2026-103',
        title: `Fan-In Structuring into ${targetNode?.label ?? hs.targetId}`,
        riskClassification: scoreToRiskLevel(score),
        riskScore: Number(score.toFixed(3)),
        uncertainty: targetNode?.uncertainty ?? 0.08,
        associatedAccounts: [hs.targetId, ...feeders],
        transactionIds: txIds,
        detectionTimestamp: new Date(Date.now() - 19 * 3600_000).toISOString(),
        detectionModel: this.activeModelId,
        patternType: 'fan_in',
        supportingEvidence: [
          `${hs.sourceCount} distinct source accounts routed $${Math.round(hs.totalAmount).toLocaleString()} into one target.`,
          'Inbound transfers cluster below typical single-wire review thresholds.',
        ],
        assignedInvestigator: 'Marcus Lindqvist',
        status: 'Escalated',
        notes: [],
        history: [
          {
            id: 'HIS-103A',
            timestamp: new Date(Date.now() - 19 * 3600_000).toISOString(),
            actor: 'TRACE Pipeline',
            action: 'case.created',
            detail: `Opened from fan-in hotspot targeting ${hs.targetId}.`,
          },
        ],
        source: 'simulated',
      });
    }

    this.cases = created;
  }

  private seedInitialNotifications() {
    this.notifications = this.cases.slice(0, 4).map((c, idx) => ({
      id: `NTF-${100 + idx}`,
      timestamp: c.detectionTimestamp,
      severity: c.riskClassification === 'critical' ? 'critical' : c.riskClassification === 'high' ? 'elevated' : 'info',
      title: `${c.id} · ${c.patternType.replace(/_/g, ' ')}`,
      detail: `${c.associatedAccounts[0]} flagged at ${(c.riskScore * 100).toFixed(0)}% risk (±${(c.uncertainty * 100).toFixed(0)}%).`,
      accountId: c.associatedAccounts[0],
      caseId: c.id,
      read: idx >= 2,
    }));
  }

  public getPublicStats(): PublicStats {
    const models = Array.from(this.models.values()).map((m) => m.metrics);
    const best = [...models].sort((a, b) => b.f1 - a.f1)[0];
    const suspTxCount = this.edges.filter((e) => e.riskScore >= 0.56 || e.isSuspicious).length;
    const openCases = this.cases.filter((c) => c.status !== 'Resolved' && c.status !== 'Dismissed').length;
    return {
      totalTransactions: this.edges.length,
      monitoredAccounts: this.nodes.length,
      activeConnections: new Set(this.edges.map((e) => `${e.source}->${e.target}`)).size,
      anomaliesIdentified: suspTxCount,
      openInvestigations: openCases,
      datasetsAvailable: this.datasetBundles.size,
      modelCount: models.length,
      topModelName: best?.modelName ?? 'Temporal Attention GNN',
      topModelF1: best?.f1 ?? 0,
    };
  }

  public getOverviewPayload(hours?: number): OverviewPayload {
    const nowMs = this.edges.length ? Math.max(...this.edges.map((e) => e.epochMs)) : Date.now();
    const filteredEdges =
      hours && hours > 0
        ? this.edges.filter((e) => e.epochMs >= nowMs - hours * 3600_000)
        : this.edges;
    const edgeSet = filteredEdges.length > 0 ? filteredEdges : this.edges;

    const minMs = edgeSet.length ? Math.min(...edgeSet.map((e) => e.epochMs)) : nowMs - 86400_000;
    const maxMs = edgeSet.length ? Math.max(...edgeSet.map((e) => e.epochMs)) : nowMs;
    const span = Math.max(3600_000, maxMs - minMs);

    const buckets = 12;
    const activityTimeline = Array.from({ length: buckets }, (_, i) => {
      const bStart = minMs + (span * i) / buckets;
      const bEnd = minMs + (span * (i + 1)) / buckets;
      const slice = edgeSet.filter((e) => e.epochMs >= bStart && (i === buckets - 1 ? e.epochMs <= bEnd : e.epochMs < bEnd));
      const d = new Date(bEnd);
      const label = hours && hours <= 48
        ? `${String(d.getUTCHours()).padStart(2, '0')}:00`
        : `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
      const susp = slice.filter((e) => e.riskScore >= 0.56 || e.isSuspicious).length;
      return {
        label,
        totalTx: slice.length,
        suspiciousTx: susp,
        volumeUsd: Math.round(slice.reduce((s, e) => s + e.amount, 0)),
        avgRisk: Number(
          (slice.reduce((s, e) => s + e.riskScore, 0) / Math.max(1, slice.length)).toFixed(3),
        ),
      };
    });

    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const heatmapMap = new Map<string, { count: number; suspicious: number }>();
    for (const d of dayNames) {
      for (let h = 0; h < 24; h += 3) {
        heatmapMap.set(`${d}-${h}`, { count: 0, suspicious: 0 });
      }
    }
    for (const e of edgeSet) {
      const dt = new Date(e.epochMs);
      const d = dayNames[dt.getUTCDay()];
      const h = Math.floor(dt.getUTCHours() / 3) * 3;
      const entry = heatmapMap.get(`${d}-${h}`)!;
      entry.count += 1;
      if (e.riskScore >= 0.56 || e.isSuspicious) entry.suspicious += 1;
    }
    const heatmap = Array.from(heatmapMap.entries()).map(([k, v]) => {
      const [day, hStr] = k.split('-');
      return { day, hour: Number(hStr), count: v.count, suspicious: v.suspicious };
    });

    const ranges = [
      { bucket: '0–20%', min: 0, max: 0.2 },
      { bucket: '20–40%', min: 0.2, max: 0.4 },
      { bucket: '40–60%', min: 0.4, max: 0.6 },
      { bucket: '60–80%', min: 0.6, max: 0.8 },
      { bucket: '80–100%', min: 0.8, max: 1.01 },
    ];
    const riskDistribution = ranges.map((r) => ({
      ...r,
      count: this.nodes.filter((n) => n.riskScore >= r.min && n.riskScore < r.max).length,
    }));

    const communityDistribution = this.communities.slice(0, 7).map((c) => {
      const memberIds = new Set(this.nodes.filter((n) => n.communityId === c.id).map((n) => n.id));
      const vol = edgeSet
        .filter((e) => memberIds.has(e.source) || memberIds.has(e.target))
        .reduce((s, e) => s + e.amount, 0);
      return {
        community: `C${c.id + 1}`,
        communityId: c.id,
        accounts: c.nodeCount,
        suspiciousAccounts: c.suspiciousCount,
        avgRisk: c.avgRisk,
        volumeUsd: Math.round(vol),
      };
    });

    const avgCount = edgeSet.length / buckets;
    const velocityTrend = activityTimeline.map((b) => ({
      label: b.label,
      velocity: Number((b.totalTx / Math.max(1, avgCount)).toFixed(2)),
      baseline: 1.0,
      anomalyThreshold: 1.65,
    }));

    let cumEdges = 0;
    const maxPossible = Math.max(1, this.nodes.length * (this.nodes.length - 1));
    const connectivityTrend = activityTimeline.map((b) => {
      cumEdges += b.totalTx;
      return {
        label: b.label,
        density: Number(((cumEdges / maxPossible) * 100).toFixed(2)),
        avgDegree: Number(((cumEdges * 2) / Math.max(1, this.nodes.length)).toFixed(2)),
        newEdges: b.totalTx,
      };
    });

    const nodeMap = new Map(this.nodes.map((n) => [n.id, n]));
    const recentAnomalies = [...edgeSet]
      .filter((e) => e.riskScore >= 0.52 || e.isSuspicious)
      .sort((a, b) => b.epochMs - a.epochMs)
      .slice(0, 8)
      .map((e) => ({
        id: e.id,
        accountId: e.source,
        accountLabel: nodeMap.get(e.source)?.label ?? e.source,
        patternTag: e.patternTag,
        amount: e.amount,
        riskScore: e.riskScore,
        uncertainty: e.uncertainty,
        timestamp: e.timestamp,
        txType: e.txType,
      }));

    const suspTxCount = edgeSet.filter((e) => e.riskScore >= 0.56 || e.isSuspicious).length;
    const highRiskAccounts = this.nodes.filter((n) => n.riskScore >= 0.58).length;
    const openCases = this.cases.filter((c) => c.status !== 'Resolved' && c.status !== 'Dismissed').length;
    const totalVolumeUsd = Math.round(edgeSet.reduce((s, e) => s + e.amount, 0));
    const flaggedVolumeUsd = Math.round(
      edgeSet.filter((e) => e.riskScore >= 0.56 || e.isSuspicious).reduce((s, e) => s + e.amount, 0),
    );
    const dataSourceSummary: Record<DataSourceLabel, number> = {
      simulated: 0,
      imported_csv: 0,
      historical_replay: 0,
    };
    edgeSet.forEach((e) => {
      dataSourceSummary[e.sourceLabel] = (dataSourceSummary[e.sourceLabel] ?? 0) + 1;
    });

    const tgnn = this.models.get('temporal_gnn')?.metrics;
    const statGcn = this.models.get('static_gcn')?.metrics;
    const insights = [
      {
        id: 'INS-1',
        title: 'Temporal vs Static Graph Lead Time',
        summary: 'Recency-weighted message passing surfaces active circular loops earlier than collapsed static adjacency snapshots.',
        metricLabel: 'Lead Time Gain',
        metricValue: tgnn && statGcn ? `+${Math.max(0, tgnn.leadTimeHours - statGcn.leadTimeHours).toFixed(1)}h` : '—',
      },
      {
        id: 'INS-2',
        title: 'Detected Structural Motifs',
        summary: `Graph scans isolated ${this.cycles.length} closed transfer cycle(s) and ${this.fanInHotspots.length} multi-source fan-in aggregator(s) in the active dataset.`,
        metricLabel: 'Active Cycles',
        metricValue: String(this.cycles.length),
      },
      {
        id: 'INS-3',
        title: 'Uncertainty-Aware Triage',
        summary: 'MC-dropout variance flags borderline accounts for human analyst review instead of hard binary thresholding.',
        metricLabel: 'Mean Brier',
        metricValue: tgnn ? tgnn.brierScore.toFixed(3) : '—',
      },
    ];

    return {
      metrics: {
        totalTransactions: edgeSet.length,
        monitoredAccounts: this.nodes.length,
        activeConnections: new Set(edgeSet.map((e) => `${e.source}->${e.target}`)).size,
        suspiciousTransactions: suspTxCount,
        highRiskAccounts,
        openInvestigations: openCases,
        networkAnomalyRate: Number(((suspTxCount / Math.max(1, edgeSet.length)) * 100).toFixed(2)),
        totalVolumeUsd,
        flaggedVolumeUsd,
        averageRiskScore: Number(
          (this.nodes.reduce((s, n) => s + n.riskScore, 0) / Math.max(1, this.nodes.length)).toFixed(3),
        ),
        activeModelId: this.activeModelId,
        dataSourceSummary,
        liveStreamActive: this.liveStreamActive,
      },
      activityTimeline,
      heatmap,
      riskDistribution,
      communityDistribution,
      velocityTrend,
      connectivityTrend,
      recentAnomalies,
      recentCases: this.cases.slice(0, 6),
      modelSummary: ALL_MODELS.map((id) => this.models.get(id)!.metrics),
      insights,
    };
  }

  public ingestLiveTransaction(): { edge: TransactionEdge; notification?: NotificationItem } {
    if (this.nodes.length < 2) {
      this.rebuildDefaultSimulatedBundle();
      this.loadActiveDatasetIntoMemory(false);
    }
    const rng = this.liveRng;
    const suspiciousPool = this.nodes.filter((n) => n.riskScore >= 0.56);
    let src: AccountNode;
    let dst: AccountNode;
    let isSusp = false;
    let pattern: PatternType = 'normal';

    if (suspiciousPool.length >= 2 && rng() < 0.24) {
      src = suspiciousPool[Math.floor(rng() * suspiciousPool.length)];
      dst = suspiciousPool[Math.floor(rng() * suspiciousPool.length)];
      if (src.id === dst.id) dst = this.nodes[(this.nodes.indexOf(src) + 1) % this.nodes.length];
      isSusp = true;
      pattern = src.patternTag === 'normal' ? 'rapid_passthrough' : src.patternTag;
    } else {
      src = this.nodes[Math.floor(rng() * this.nodes.length)];
      const peers = this.nodes.filter((n) => n.communityId === src.communityId && n.id !== src.id);
      dst = peers.length && rng() < 0.7 ? peers[Math.floor(rng() * peers.length)] : this.nodes[Math.floor(rng() * this.nodes.length)];
      if (src.id === dst.id) dst = this.nodes[(this.nodes.indexOf(src) + 1) % this.nodes.length];
    }

    const amount = isSusp
      ? Math.round((8_900 + rng() * 54_000) * 100) / 100
      : Math.round((1_200 + rng() * 24_000) * 100) / 100;
    const types: TransactionType[] = isSusp ? ['swift', 'crypto_bridge', 'wire'] : ['ach', 'wire', 'internal', 'trade_settlement'];
    const now = Date.now();
    const edge: TransactionEdge = {
      id: `TX-LIVE-${String(this.liveSeq++).padStart(4, '0')}`,
      source: src.id,
      target: dst.id,
      amount,
      currency: 'USD',
      timestamp: new Date(now).toISOString(),
      epochMs: now,
      txType: types[Math.floor(rng() * types.length)],
      status: isSusp ? 'flagged' : 'completed',
      riskScore: isSusp ? Number((0.66 + rng() * 0.28).toFixed(3)) : Number((0.08 + rng() * 0.26).toFixed(3)),
      uncertainty: Number((0.04 + rng() * 0.08).toFixed(3)),
      isSuspicious: isSusp,
      patternTag: pattern,
      sourceLabel: this.activeDatasetId === DEFAULT_DATASET_ID ? 'simulated' : 'imported_csv',
      latencyHours: isSusp ? Number((0.3 + rng() * 1.1).toFixed(2)) : undefined,
    };

    this.edges.push(edge);
    if (this.edges.length > 750) this.edges.shift();
    src.outVolume += edge.amount;
    src.txCount += 1;
    dst.inVolume += edge.amount;
    dst.txCount += 1;

    let notification: NotificationItem | undefined;
    if (isSusp) {
      notification = {
        id: `NTF-LIVE-${crypto.randomBytes(3).toString('hex')}`,
        timestamp: edge.timestamp,
        severity: edge.riskScore >= 0.8 ? 'critical' : 'elevated',
        title: `Live anomaly · ${pattern.replace(/_/g, ' ')}`,
        detail: `${src.id} → ${dst.id} ($${Math.round(edge.amount).toLocaleString()}) scored ${(edge.riskScore * 100).toFixed(0)}%.`,
        accountId: src.id,
        read: false,
      };
      this.notifications.unshift(notification);
      if (this.notifications.length > 40) this.notifications.length = 40;
    }

    return { edge, notification };
  }

  public getEarlyWarning() {
    return buildEarlyWarningData(this.nodes, this.edges, this.cycles);
  }

  public getExplanation(accountId: string, modelId?: ModelId) {
    const model = this.models.get(modelId ?? this.activeModelId) ?? this.models.get('temporal_gnn')!;
    return explainAccount(accountId, this.nodes, this.edges, this.cycles, model);
  }

  public getCounterfactual(
    accountId: string,
    removedFeatures: string[],
    removedEdgeIds: string[],
    modelId?: ModelId,
  ) {
    const model = this.models.get(modelId ?? this.activeModelId) ?? this.models.get('temporal_gnn')!;
    return runCounterfactual(
      accountId,
      this.nodes,
      this.edges,
      this.cycles,
      model,
      removedFeatures,
      removedEdgeIds,
    );
  }
}
