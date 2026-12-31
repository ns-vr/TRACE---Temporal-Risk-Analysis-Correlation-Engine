export type AccountType =
  | 'individual'
  | 'business'
  | 'shell_entity'
  | 'bank_account'
  | 'institution';

export type TransactionType =
  | 'wire'
  | 'ach'
  | 'swift'
  | 'internal'
  | 'crypto_bridge'
  | 'trade_settlement';

export type TransactionStatus = 'completed' | 'flagged' | 'held' | 'pending';

export type DataSourceLabel = 'simulated' | 'imported_csv' | 'historical_replay';

export type PatternType =
  | 'normal'
  | 'circular_flow'
  | 'fan_in'
  | 'layered_chain'
  | 'rapid_passthrough'
  | 'concentration_shift';

export type RiskLevel = 'low' | 'elevated' | 'high' | 'critical';

export type ModelId =
  | 'rule_based'
  | 'isolation_forest'
  | 'xgboost'
  | 'static_gcn'
  | 'temporal_gnn';

export type CaseStatus =
  | 'New'
  | 'Under Review'
  | 'Escalated'
  | 'Resolved'
  | 'Dismissed';

export type UserRole = 'Investigator' | 'Lead Analyst' | 'ML Researcher' | 'Admin';

export interface AccountNode {
  id: string;
  label: string;
  accountType: AccountType;
  institution: string;
  jurisdiction: string;
  communityId: number;
  createdAt: string;
  inVolume: number;
  outVolume: number;
  txCount: number;
  degree: number;
  inDegree: number;
  outDegree: number;
  velocityScore: number; // tx/hour burst
  concentrationRatio: number; // max counterparty share 0..1
  passThroughRatio: number; // min(in,out)/max(in,out)
  riskScore: number; // 0..1 latest model risk
  uncertainty: number; // 0..1 epistemic uncertainty (std dev)
  riskLevel: RiskLevel;
  isGroundTruthSuspicious: boolean;
  patternTag: PatternType;
  source: DataSourceLabel;
  x?: number;
  y?: number;
}

export interface TransactionEdge {
  id: string;
  source: string;
  target: string;
  amount: number;
  currency: string;
  timestamp: string;
  epochMs: number;
  txType: TransactionType;
  status: TransactionStatus;
  riskScore: number; // 0..1
  uncertainty: number; // 0..1
  isSuspicious: boolean;
  patternTag: PatternType;
  sourceLabel: DataSourceLabel;
  latencyHours?: number; // time since previous inbound transfer on source account
  cycleId?: string;
}

export interface NodeFeatures {
  nodeId: string;
  logVolume: number;
  txCountNorm: number;
  inOutBalance: number;
  passThroughRatio: number;
  concentrationRatio: number;
  velocityBurst: number;
  cycleMembership: number; // 0..1
  fanInRatio: number;
  chainDepth: number;
  neighborAvgRisk: number;
  temporalRecencyWeight: number;
  volumeDriftZ: number;
  crossBorderRatio: number;
  nightActivityRatio: number;
}

export interface ModelMetrics {
  modelId: ModelId;
  modelName: string;
  version: string;
  family: string;
  status: 'trained' | 'untrained';
  trainedAt: string;
  datasetHash: string;
  sampleCount: number;
  featureCount: number;
  precision: number;
  recall: number;
  f1: number;
  prAuc: number;
  rocAuc: number;
  fpr: number;
  latencyMs: number;
  leadTimeHours: number;
  shiftF1: number;
  brierScore: number;
  ece: number;
  hyperparameters: Record<string, string | number | boolean>;
  enabledFeatures: string[];
  prCurve: Array<{ recall: number; precision: number; threshold: number }>;
  rocCurve: Array<{ fpr: number; tpr: number }>;
  featureImportances: Array<{ feature: string; importance: number }>;
  confusionMatrix: { tp: number; fp: number; tn: number; fn: number };
  labelSource?: 'ground_truth' | 'structural_proxy';
  notes: string;
}

export interface ExperimentRun {
  id: string;
  experimentCode: 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'ABLATION';
  title: string;
  hypothesis: string;
  ranAt: string;
  configHash: string;
  datasetSeed: number;
  summary: string;
  winner: string;
  variants: Array<{
    name: string;
    precision: number;
    recall: number;
    f1: number;
    prAuc: number;
    rocAuc: number;
    fpr: number;
    leadTimeHours: number;
    latencyMs: number;
    brierScore?: number;
  }>;
  reproConfig: Record<string, string | number | boolean>;
}

export interface EarlyWarningPoint {
  windowIndex: number;
  label: string;
  timestamp: string;
  predictedRisk: number;
  observedRisk: number;
  uncertaintyLow: number;
  uncertaintyHigh: number;
  velocityIndex: number;
  concentrationIndex: number;
  emergingCommunities: number;
  activeCycles: number;
  isForecast: boolean;
}

export interface EarlyWarningSignal {
  id: string;
  title: string;
  category:
    | 'emerging_community'
    | 'relationship_drift'
    | 'velocity_surge'
    | 'concentration_rise'
    | 'emerging_cycle'
    | 'behavioral_deviation';
  affectedAccounts: string[];
  predictedRisk: number;
  observedRisk: number;
  uncertainty: number;
  leadTimeHours: number;
  detectedAt: string;
  evidenceSummary: string;
  isConfirmed: boolean;
}

export interface FeatureContribution {
  feature: string;
  label: string;
  value: number;
  baseline: number;
  zScore: number;
  contribution: number; // positive increases risk, negative decreases risk
}

export interface ExplanationResult {
  accountId: string;
  accountLabel: string;
  modelId: ModelId;
  modelName: string;
  predictedRisk: number;
  uncertainty: number;
  confidenceInterval: [number, number];
  riskLevel: RiskLevel;
  contributions: FeatureContribution[];
  suspiciousPaths: Array<{
    id: string;
    type: PatternType;
    nodes: string[];
    edgeIds: string[];
    totalAmount: number;
    spanHours: number;
  }>;
  historicalDeviations: Array<{
    metric: string;
    current: number;
    baseline: number;
    unit: string;
    zScore: number;
  }>;
  supportingEvidence: string[];
  disclaimer: string;
}

export interface CounterfactualResult {
  accountId: string;
  modelId: ModelId;
  originalScore: number;
  counterfactualScore: number;
  delta: number;
  removedFeatures: string[];
  removedEdgeIds: string[];
  originalRiskLevel: RiskLevel;
  newRiskLevel: RiskLevel;
  interpretation: string;
}

export interface CaseNote {
  id: string;
  author: string;
  role: UserRole;
  createdAt: string;
  text: string;
}

export interface CaseAuditEntry {
  id: string;
  timestamp: string;
  actor: string;
  action: string;
  detail: string;
}

export interface InvestigationCase {
  id: string;
  title: string;
  riskClassification: RiskLevel;
  riskScore: number;
  uncertainty: number;
  associatedAccounts: string[];
  transactionIds: string[];
  detectionTimestamp: string;
  detectionModel: ModelId;
  patternType: PatternType;
  supportingEvidence: string[];
  assignedInvestigator: string;
  status: CaseStatus;
  notes: CaseNote[];
  history: CaseAuditEntry[];
  source: DataSourceLabel;
}

export interface NotificationItem {
  id: string;
  timestamp: string;
  severity: 'info' | 'elevated' | 'critical';
  title: string;
  detail: string;
  accountId?: string;
  caseId?: string;
  read: boolean;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actor: string;
  role: UserRole;
  action: string;
  resource: string;
  outcome: 'success' | 'rejected';
  detail: string;
}

export interface SimulatorConfig {
  seed: number;
  accountCount: number;
  institutionCount: number;
  density: number; // 1..5
  volumeScale: number; // 0.5..3
  distributionShift: boolean;
  scenarios: {
    circular_flow: boolean;
    fan_in: boolean;
    layered_chain: boolean;
    rapid_passthrough: boolean;
    concentration_shift: boolean;
  };
}

export interface DashboardMetrics {
  totalTransactions: number;
  monitoredAccounts: number;
  activeConnections: number;
  suspiciousTransactions: number;
  highRiskAccounts: number;
  openInvestigations: number;
  networkAnomalyRate: number;
  totalVolumeUsd: number;
  flaggedVolumeUsd: number;
  averageRiskScore: number;
  activeModelId: ModelId;
  dataSourceSummary: Record<DataSourceLabel, number>;
  liveStreamActive: boolean;
}

export interface OverviewPayload {
  metrics: DashboardMetrics;
  activityTimeline: Array<{
    label: string;
    totalTx: number;
    suspiciousTx: number;
    volumeUsd: number;
    avgRisk: number;
  }>;
  heatmap: Array<{
    day: string;
    hour: number;
    count: number;
    suspicious: number;
  }>;
  riskDistribution: Array<{
    bucket: string;
    count: number;
    min: number;
    max: number;
  }>;
  communityDistribution: Array<{
    community: string;
    communityId: number;
    accounts: number;
    suspiciousAccounts: number;
    avgRisk: number;
    volumeUsd: number;
  }>;
  velocityTrend: Array<{
    label: string;
    velocity: number;
    baseline: number;
    anomalyThreshold: number;
  }>;
  connectivityTrend: Array<{
    label: string;
    density: number;
    avgDegree: number;
    newEdges: number;
  }>;
  recentAnomalies: Array<{
    id: string;
    accountId: string;
    accountLabel: string;
    patternTag: PatternType;
    amount: number;
    riskScore: number;
    uncertainty: number;
    timestamp: string;
    txType: TransactionType;
  }>;
  recentCases: InvestigationCase[];
  modelSummary: ModelMetrics[];
  insights: Array<{
    id: string;
    title: string;
    summary: string;
    metricLabel: string;
    metricValue: string;
  }>;
}

export interface GraphResponse {
  nodes: AccountNode[];
  edges: TransactionEdge[];
  cycles: Array<{ id: string; nodes: string[]; edgeIds: string[]; totalAmount: number }>;
  fanInHotspots: Array<{ targetId: string; sourceCount: number; totalAmount: number }>;
  communities: Array<{ id: number; nodeCount: number; avgRisk: number; suspiciousCount: number }>;
  timeRange: { minMs: number; maxMs: number };
}

export interface DatasetRecord {
  id: string;
  name: string;
  format: 'simulated' | 'csv' | 'json';
  sourceLabel: DataSourceLabel;
  accountCount: number;
  transactionCount: number;
  totalVolumeUsd: number;
  hasGroundTruthLabels: boolean;
  createdAt: string;
  createdBy: string;
  description: string;
  isDefault?: boolean;
}

export interface DatasetPreviewPayload {
  dataset: DatasetRecord;
  sampleAccounts: AccountNode[];
  sampleTransactions: TransactionEdge[];
}

export interface PublicStats {
  totalTransactions: number;
  monitoredAccounts: number;
  activeConnections: number;
  anomaliesIdentified: number;
  openInvestigations: number;
  datasetsAvailable: number;
  modelCount: number;
  topModelName: string;
  topModelF1: number;
}

export interface AuthSession {
  token: string;
  user: {
    id: string;
    name: string;
    email: string;
    role: UserRole;
  };
}

export interface AppStateSummary {
  environment: 'Simulated Research Sandbox' | 'Uploaded Dataset Workspace';
  activeModelId: ModelId;
  activeDatasetId: string;
  activeDatasetName: string;
  datasets: DatasetRecord[];
  simulatorConfig: SimulatorConfig;
  authConfigured: boolean;
  needsAdminSetup: boolean;
  dataSource: DataSourceLabel;
}

