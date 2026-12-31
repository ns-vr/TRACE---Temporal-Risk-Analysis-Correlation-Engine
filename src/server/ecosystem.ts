import type {
  AccountNode,
  AccountType,
  DataSourceLabel,
  NodeFeatures,
  PatternType,
  RiskLevel,
  SimulatorConfig,
  TransactionEdge,
  TransactionType,
} from '../shared/types.ts';

export const DEFAULT_SIMULATOR_CONFIG: SimulatorConfig = {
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
};

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

const INSTITUTIONS = [
  'Meridian Clearing',
  'Nordic Trade Bank',
  'Pacific Custody',
  'Helvetia Trust',
  'Atlas Commercial',
  'Strait Settlement',
  'Vanguard Mercantile',
  'Caledonia Reserve',
];

const JURISDICTIONS_CORE = ['US', 'GB', 'DE', 'CH', 'SG', 'NL'];
const JURISDICTIONS_OFFSHORE = ['KY', 'VG', 'PA', 'CY', 'BZ', 'AE'];

const BUSINESS_PREFIXES = [
  'Northstar', 'Kestrel', 'Solstice', 'Harbor', 'Vertex', 'Bramwell',
  'Alder', 'Corbel', 'Linden', 'Redwood', 'Cairn', 'Bayside', 'Quarry',
  'Vesper', 'Kestrel', 'Tamarind', 'Monolith', 'Aegis',
];

const BUSINESS_SUFFIXES = [
  'Logistics', 'Holdings', 'Trading', 'Capital', 'Maritime', 'Imports',
  'Advisory', 'Commodities', 'Systems', 'Ventures', 'Clearing', 'Supply',
];

const PERSON_FIRST = [
  'Elena', 'Marcus', 'Priya', 'Henrik', 'Nadia', 'David', 'Sora', 'Lucas',
  'Amara', 'Claire', 'Mateo', 'Farah', 'Owen', 'Mei', 'Tariq', 'Ines',
];

const PERSON_LAST = [
  'Vance', 'Lindqvist', 'Patel', 'Kowalski', 'Haddad', 'Chen', 'Okafor',
  'Novak', 'Mercer', 'Richter', 'Takahashi', 'Almeida', 'Bauer', 'Solis',
];

export function scoreToRiskLevel(score: number): RiskLevel {
  if (score >= 0.78) return 'critical';
  if (score >= 0.58) return 'high';
  if (score >= 0.36) return 'elevated';
  return 'low';
}

export interface GeneratedEcosystem {
  nodes: AccountNode[];
  edges: TransactionEdge[];
  cycles: Array<{ id: string; nodes: string[]; edgeIds: string[]; totalAmount: number }>;
  fanInHotspots: Array<{ targetId: string; sourceCount: number; totalAmount: number }>;
  communities: Array<{ id: number; nodeCount: number; avgRisk: number; suspiciousCount: number }>;
  referenceNowMs: number;
}

export function generateEcosystem(
  config: SimulatorConfig,
  sourceLabel: DataSourceLabel = 'simulated',
): GeneratedEcosystem {
  const rng = mulberry32(config.seed + (config.distributionShift ? 997 : 0));
  const referenceNowMs = Date.now();
  const windowDays = 14;
  const windowMs = windowDays * 24 * 60 * 60 * 1000;
  const startMs = referenceNowMs - windowMs;

  const accountCount = Math.max(40, Math.min(220, config.accountCount));
  const instList = INSTITUTIONS.slice(0, Math.max(3, Math.min(INSTITUTIONS.length, config.institutionCount)));
  const nodes: AccountNode[] = [];
  const edges: TransactionEdge[] = [];
  const shiftMult = config.distributionShift ? 1.48 : 1.0;

  const pick = <T,>(arr: T[]): T => arr[Math.floor(rng() * arr.length)];
  const randRange = (min: number, max: number) => min + rng() * (max - min);

  // Create legitimate institutions & accounts across communities
  const numCommunities = Math.max(4, Math.min(7, Math.round(accountCount / 18)));
  for (let i = 0; i < accountCount; i++) {
    const idx = String(i + 1).padStart(4, '0');
    let accountType: AccountType = 'business';
    const r = rng();
    if (i < instList.length) {
      accountType = 'institution';
    } else if (r < 0.34) {
      accountType = 'individual';
    } else if (r < 0.7) {
      accountType = 'business';
    } else if (r < 0.92) {
      accountType = 'bank_account';
    } else {
      accountType = 'shell_entity';
    }

    let label: string;
    if (accountType === 'institution') {
      label = instList[i] ?? `Reserve Node ${idx}`;
    } else if (accountType === 'individual') {
      label = `${pick(PERSON_FIRST)} ${pick(PERSON_LAST)}`;
    } else if (accountType === 'shell_entity') {
      label = `${pick(BUSINESS_PREFIXES)} ${pick(['Holdings', 'Offshore', 'Nominees', 'Trust'])} ${String(10 + (i % 89))}`;
    } else {
      label = `${pick(BUSINESS_PREFIXES)} ${pick(BUSINESS_SUFFIXES)}`;
    }

    const communityId = i % numCommunities;
    const jurisdiction =
      accountType === 'shell_entity' && rng() < 0.75
        ? pick(JURISDICTIONS_OFFSHORE)
        : pick(JURISDICTIONS_CORE);

    nodes.push({
      id: `ACC-${idx}`,
      label,
      accountType,
      institution: pick(instList),
      jurisdiction,
      communityId,
      createdAt: new Date(startMs - Math.floor(randRange(20, 420) * 86400_000)).toISOString(),
      inVolume: 0,
      outVolume: 0,
      txCount: 0,
      degree: 0,
      inDegree: 0,
      outDegree: 0,
      velocityScore: 0,
      concentrationRatio: 0,
      passThroughRatio: 0,
      riskScore: 0.08,
      uncertainty: 0.05,
      riskLevel: 'low',
      isGroundTruthSuspicious: false,
      patternTag: 'normal',
      source: sourceLabel,
    });
  }

  let edgeSeq = 1;
  const addEdge = (
    source: string,
    target: string,
    amount: number,
    epochMs: number,
    txType: TransactionType,
    isSuspicious: boolean,
    patternTag: PatternType,
    cycleId?: string,
    latencyHours?: number,
  ) => {
    if (source === target) return;
    const id = `TX-${String(edgeSeq++).padStart(5, '0')}`;
    edges.push({
      id,
      source,
      target,
      amount: Math.round(amount * 100) / 100,
      currency: 'USD',
      timestamp: new Date(epochMs).toISOString(),
      epochMs,
      txType,
      status: isSuspicious && rng() < 0.25 ? 'flagged' : 'completed',
      riskScore: 0.05,
      uncertainty: 0.04,
      isSuspicious,
      patternTag,
      sourceLabel,
      cycleId,
      latencyHours,
    });
  };

  // Baseline legitimate community traffic
  const txPerAccount = Math.max(2, Math.round(config.density * 1.45));
  const normalTxTypes: TransactionType[] = ['ach', 'wire', 'internal', 'trade_settlement'];
  for (let i = 0; i < nodes.length; i++) {
    const src = nodes[i];
    const count = Math.max(1, Math.floor(txPerAccount * randRange(0.5, 1.5)));
    for (let k = 0; k < count; k++) {
      // 76% intra-community, 24% inter-community
      const sameComm = rng() < 0.76;
      let dst: AccountNode;
      if (sameComm) {
        const peers = nodes.filter((n) => n.communityId === src.communityId && n.id !== src.id);
        dst = peers.length ? pick(peers) : pick(nodes);
      } else {
        dst = pick(nodes);
      }
      if (dst.id === src.id) continue;

      const baseAmt =
        src.accountType === 'institution'
          ? randRange(35_000, 190_000)
          : src.accountType === 'business'
            ? randRange(4_200, 48_000)
            : randRange(450, 9_800);

      // Simulate realistic business-hours distribution (slight drift if distributionShift=true)
      const dayOffset = Math.floor(randRange(0, windowDays)) * 86400_000;
      const hourOffset = config.distributionShift
        ? Math.floor(randRange(0, 24)) * 3600_000
        : Math.floor(randRange(8, 19)) * 3600_000;
      const minOffset = Math.floor(randRange(0, 60)) * 60_000;
      const ts = Math.min(referenceNowMs - 60_000, startMs + dayOffset + hourOffset + minOffset);

      addEdge(
        src.id,
        dst.id,
        baseAmt * config.volumeScale * shiftMult,
        ts,
        pick(normalTxTypes),
        false,
        'normal',
      );
    }
  }

  // Reserve disjoint pools of accounts for suspicious scenarios so ground-truth is clean
  const nonInst = nodes.slice(instList.length);
  let cursor = 0;
  const takeNodes = (count: number, preferShell = false): AccountNode[] => {
    const out: AccountNode[] = [];
    if (preferShell) {
      const shells = nonInst.filter((n) => n.accountType === 'shell_entity' && !n.isGroundTruthSuspicious);
      for (const s of shells) {
        if (out.length >= count) break;
        out.push(s);
      }
    }
    while (out.length < count && cursor < nonInst.length) {
      const candidate = nonInst[cursor++];
      if (!candidate.isGroundTruthSuspicious && !out.includes(candidate)) {
        out.push(candidate);
      }
    }
    return out;
  };

  // Scenario 1: Circular transaction flows (2 rings)
  if (config.scenarios.circular_flow) {
    const ringConfigs = [
      { len: 4, baseAmount: 84_000 * config.volumeScale * shiftMult, daysAgo: 2.2 },
      { len: 3, baseAmount: 52_000 * config.volumeScale * shiftMult, daysAgo: 5.5 },
    ];
    ringConfigs.forEach((rc, rIdx) => {
      const members = takeNodes(rc.len, true);
      if (members.length < rc.len) return;
      const cycleId = `CYC-${rIdx + 1}`;
      const baseTs = referenceNowMs - rc.daysAgo * 86400_000;
      members.forEach((m) => {
        m.isGroundTruthSuspicious = true;
        m.patternTag = 'circular_flow';
        m.jurisdiction = pick(JURISDICTIONS_OFFSHORE);
      });
      // Two passes around the ring for clear velocity signature
      for (let round = 0; round < 2; round++) {
        let amt = rc.baseAmount * (round === 0 ? 1 : 0.72);
        for (let i = 0; i < members.length; i++) {
          const src = members[i];
          const dst = members[(i + 1) % members.length];
          const hopDelayHours = randRange(0.4, 2.6);
          const ts = baseTs + round * 14 * 3600_000 + i * hopDelayHours * 3600_000;
          addEdge(
            src.id,
            dst.id,
            amt,
            Math.min(referenceNowMs - 30_000, ts),
            round === 0 ? 'swift' : 'wire',
            true,
            'circular_flow',
            cycleId,
            hopDelayHours,
          );
          amt *= randRange(0.92, 0.97); // typical small fee haircut
        }
      }
    });
  }

  // Scenario 2: Fan-in structuring (multiple feeder accounts -> 1 aggregator)
  if (config.scenarios.fan_in) {
    const group = takeNodes(7, false);
    if (group.length >= 6) {
      const aggregator = group[0];
      const feeders = group.slice(1);
      aggregator.isGroundTruthSuspicious = true;
      aggregator.patternTag = 'fan_in';
      aggregator.accountType = 'shell_entity';
      aggregator.jurisdiction = pick(JURISDICTIONS_OFFSHORE);

      const baseTs = referenceNowMs - 1.4 * 86400_000;
      feeders.forEach((f, idx) => {
        f.isGroundTruthSuspicious = true;
        f.patternTag = 'fan_in';
        // Sub-threshold amounts (~$9,200 - $9,850) structured closely together
        const amt = randRange(8_900, 9_880) * config.volumeScale * shiftMult;
        addEdge(
          f.id,
          aggregator.id,
          amt,
          Math.min(referenceNowMs - 45_000, baseTs + idx * randRange(0.3, 1.1) * 3600_000),
          idx % 2 === 0 ? 'wire' : 'crypto_bridge',
          true,
          'fan_in',
          undefined,
          randRange(0.5, 2.2),
        );
        // Second burst to elevate velocity
        if (idx < 4) {
          addEdge(
            f.id,
            aggregator.id,
            amt * randRange(0.88, 0.99),
            Math.min(referenceNowMs - 30_000, baseTs + (6 + idx * 0.45) * 3600_000),
            'ach',
            true,
            'fan_in',
            undefined,
            randRange(0.4, 1.4),
          );
        }
      });
    }
  }

  // Scenario 3: Layered cross-border transaction chain
  if (config.scenarios.layered_chain) {
    const chain = takeNodes(5, true);
    if (chain.length === 5) {
      const baseTs = referenceNowMs - 3.6 * 86400_000;
      let amt = 148_000 * config.volumeScale * shiftMult;
      chain.forEach((n, i) => {
        n.isGroundTruthSuspicious = true;
        n.patternTag = 'layered_chain';
        if (i > 0 && i < chain.length - 1) {
          n.accountType = 'shell_entity';
          n.jurisdiction = JURISDICTIONS_OFFSHORE[i % JURISDICTIONS_OFFSHORE.length];
        }
      });
      for (let i = 0; i < chain.length - 1; i++) {
        const delayH = randRange(0.6, 2.1);
        addEdge(
          chain[i].id,
          chain[i + 1].id,
          amt,
          baseTs + i * delayH * 3600_000,
          i % 2 === 0 ? 'swift' : 'crypto_bridge',
          true,
          'layered_chain',
          undefined,
          delayH,
        );
        amt *= randRange(0.91, 0.96);
      }
    }
  }

  // Scenario 4: Rapid account-to-account pass-through
  if (config.scenarios.rapid_passthrough) {
    const trio = takeNodes(3, false);
    if (trio.length === 3) {
      const [origin, mule, sink] = trio;
      trio.forEach((n) => {
        n.isGroundTruthSuspicious = true;
        n.patternTag = 'rapid_passthrough';
      });
      mule.accountType = 'bank_account';
      sink.jurisdiction = pick(JURISDICTIONS_OFFSHORE);

      for (let burst = 0; burst < 3; burst++) {
        const ts = referenceNowMs - (0.6 + burst * 0.9) * 86400_000;
        const amt = randRange(24_000, 41_000) * config.volumeScale * shiftMult;
        addEdge(origin.id, mule.id, amt, ts, 'wire', true, 'rapid_passthrough', undefined, 0.25);
        addEdge(
          mule.id,
          sink.id,
          amt * randRange(0.95, 0.99),
          Math.min(referenceNowMs - 20_000, ts + randRange(0.18, 0.65) * 3600_000),
          'crypto_bridge',
          true,
          'rapid_passthrough',
          undefined,
          0.32,
        );
      }
    }
  }

  // Scenario 5: Unusual concentration shift (emerging relationship)
  if (config.scenarios.concentration_shift) {
    const pair = takeNodes(3, false);
    if (pair.length === 3) {
      const [hub, partnerA, partnerB] = pair;
      hub.isGroundTruthSuspicious = true;
      hub.patternTag = 'concentration_shift';
      partnerA.isGroundTruthSuspicious = true;
      partnerA.patternTag = 'concentration_shift';
      partnerA.jurisdiction = pick(JURISDICTIONS_OFFSHORE);

      for (let k = 0; k < 5; k++) {
        const ts = referenceNowMs - (0.2 + k * 0.14) * 86400_000;
        addEdge(
          hub.id,
          partnerA.id,
          randRange(28_000, 46_000) * config.volumeScale * shiftMult,
          Math.min(referenceNowMs - 15_000, ts),
          'swift',
          true,
          'concentration_shift',
          undefined,
          randRange(0.8, 2.0),
        );
      }
      addEdge(
        partnerA.id,
        partnerB.id,
        randRange(62_000, 94_000) * config.volumeScale * shiftMult,
        referenceNowMs - 0.1 * 86400_000,
        'wire',
        true,
        'concentration_shift',
        undefined,
        0.7,
      );
    }
  }

  edges.sort((a, b) => a.epochMs - b.epochMs);

  const enriched = recomputeGraphAnalytics(nodes, edges);
  return {
    ...enriched,
    referenceNowMs,
  };
}

export function detectCycles(
  nodes: AccountNode[],
  edges: TransactionEdge[],
  maxLen = 5,
  maxCycles = 16,
): Array<{ id: string; nodes: string[]; edgeIds: string[]; totalAmount: number }> {
  const adj = new Map<string, TransactionEdge[]>();
  for (const e of edges) {
    if (!adj.has(e.source)) adj.set(e.source, []);
    adj.get(e.source)!.push(e);
  }

  const seen = new Set<string>();
  const cycles: Array<{ id: string; nodes: string[]; edgeIds: string[]; totalAmount: number }> = [];
  const nodeIds = nodes.map((n) => n.id);

  const canonicalKey = (path: string[]): string => {
    let best = path.join('->');
    for (let i = 1; i < path.length; i++) {
      const rot = [...path.slice(i), ...path.slice(0, i)].join('->');
      if (rot < best) best = rot;
    }
    return best;
  };

  for (const start of nodeIds) {
    if (cycles.length >= maxCycles) break;
    const stack: Array<{ node: string; path: string[]; edgeIds: string[]; amt: number }> = [
      { node: start, path: [start], edgeIds: [], amt: 0 },
    ];
    let steps = 0;
    while (stack.length > 0 && steps < 280 && cycles.length < maxCycles) {
      steps++;
      const cur = stack.pop()!;
      const outs = adj.get(cur.node) ?? [];
      for (const e of outs) {
        if (e.target === start && cur.path.length >= 3) {
          const key = canonicalKey(cur.path);
          if (!seen.has(key)) {
            seen.add(key);
            cycles.push({
              id: `CYC-${cycles.length + 1}`,
              nodes: [...cur.path],
              edgeIds: [...cur.edgeIds, e.id],
              totalAmount: Math.round((cur.amt + e.amount) * 100) / 100,
            });
          }
        } else if (cur.path.length < maxLen && !cur.path.includes(e.target) && e.target > start) {
          stack.push({
            node: e.target,
            path: [...cur.path, e.target],
            edgeIds: [...cur.edgeIds, e.id],
            amt: cur.amt + e.amount,
          });
        }
      }
    }
  }
  return cycles;
}

export function detectFanInHotspots(
  edges: TransactionEdge[],
  minDistinctSources = 4,
): Array<{ targetId: string; sourceCount: number; totalAmount: number }> {
  const map = new Map<string, { sources: Set<string>; totalAmount: number }>();
  for (const e of edges) {
    if (!map.has(e.target)) map.set(e.target, { sources: new Set(), totalAmount: 0 });
    const entry = map.get(e.target)!;
    entry.sources.add(e.source);
    entry.totalAmount += e.amount;
  }
  return Array.from(map.entries())
    .filter(([, v]) => v.sources.size >= minDistinctSources)
    .map(([targetId, v]) => ({
      targetId,
      sourceCount: v.sources.size,
      totalAmount: Math.round(v.totalAmount * 100) / 100,
    }))
    .sort((a, b) => b.sourceCount - a.sourceCount || b.totalAmount - a.totalAmount);
}

export function runLabelPropagation(nodes: AccountNode[], edges: TransactionEdge[], iterations = 6) {
  const neighbors = new Map<string, Map<string, number>>();
  for (const n of nodes) neighbors.set(n.id, new Map());
  for (const e of edges) {
    const a = neighbors.get(e.source);
    const b = neighbors.get(e.target);
    if (!a || !b) continue;
    a.set(e.target, (a.get(e.target) ?? 0) + 1);
    b.set(e.source, (b.get(e.source) ?? 0) + 1);
  }
  const labels = new Map<string, number>();
  nodes.forEach((n) => labels.set(n.id, n.communityId));

  for (let it = 0; it < iterations; it++) {
    for (const n of nodes) {
      const nbrs = neighbors.get(n.id);
      if (!nbrs || nbrs.size === 0) continue;
      const counts = new Map<number, number>();
      nbrs.forEach((w, peer) => {
        const lbl = labels.get(peer) ?? 0;
        counts.set(lbl, (counts.get(lbl) ?? 0) + w);
      });
      let bestLbl = labels.get(n.id) ?? 0;
      let bestW = -1;
      counts.forEach((w, lbl) => {
        if (w > bestW) {
          bestW = w;
          bestLbl = lbl;
        }
      });
      labels.set(n.id, bestLbl);
    }
  }

  // Remap community labels sequentially 0..k-1
  const remap = new Map<number, number>();
  let nextId = 0;
  for (const n of nodes) {
    const raw = labels.get(n.id) ?? 0;
    if (!remap.has(raw)) remap.set(raw, nextId++);
    n.communityId = remap.get(raw)!;
  }
}

export function recomputeGraphAnalytics(
  nodes: AccountNode[],
  edges: TransactionEdge[],
): {
  nodes: AccountNode[];
  edges: TransactionEdge[];
  cycles: Array<{ id: string; nodes: string[]; edgeIds: string[]; totalAmount: number }>;
  fanInHotspots: Array<{ targetId: string; sourceCount: number; totalAmount: number }>;
  communities: Array<{ id: number; nodeCount: number; avgRisk: number; suspiciousCount: number }>;
} {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const inEdges = new Map<string, TransactionEdge[]>();
  const outEdges = new Map<string, TransactionEdge[]>();
  for (const n of nodes) {
    n.inVolume = 0;
    n.outVolume = 0;
    n.txCount = 0;
    n.inDegree = 0;
    n.outDegree = 0;
    n.degree = 0;
    inEdges.set(n.id, []);
    outEdges.set(n.id, []);
  }

  for (const e of edges) {
    const s = nodeMap.get(e.source);
    const t = nodeMap.get(e.target);
    if (s) {
      s.outVolume += e.amount;
      s.txCount += 1;
      outEdges.get(s.id)!.push(e);
    }
    if (t) {
      t.inVolume += e.amount;
      t.txCount += 1;
      inEdges.get(t.id)!.push(e);
    }
  }

  for (const n of nodes) {
    const ins = inEdges.get(n.id) ?? [];
    const outs = outEdges.get(n.id) ?? [];
    const inPeers = new Set(ins.map((e) => e.source));
    const outPeers = new Set(outs.map((e) => e.target));
    n.inDegree = inPeers.size;
    n.outDegree = outPeers.size;
    n.degree = new Set([...inPeers, ...outPeers]).size;

    const totalVol = n.inVolume + n.outVolume;
    const maxVol = Math.max(n.inVolume, n.outVolume);
    n.passThroughRatio = maxVol > 0 ? Math.min(n.inVolume, n.outVolume) / maxVol : 0;

    // Counterparty volume concentration (max share to/from a single peer)
    const peerVol = new Map<string, number>();
    for (const e of ins) peerVol.set(e.source, (peerVol.get(e.source) ?? 0) + e.amount);
    for (const e of outs) peerVol.set(e.target, (peerVol.get(e.target) ?? 0) + e.amount);
    let maxPeer = 0;
    peerVol.forEach((v) => {
      if (v > maxPeer) maxPeer = v;
    });
    n.concentrationRatio = totalVol > 0 ? maxPeer / totalVol : 0;

    // Velocity burst: max transactions in any rolling 24h window divided by avg
    const allTs = [...ins, ...outs].map((e) => e.epochMs).sort((a, b) => a - b);
    let maxIn24h = 0;
    let left = 0;
    for (let right = 0; right < allTs.length; right++) {
      while (allTs[right] - allTs[left] > 24 * 3600_000) left++;
      if (right - left + 1 > maxIn24h) maxIn24h = right - left + 1;
    }
    n.velocityScore = Math.round((maxIn24h / Math.max(1, allTs.length / 7)) * 100) / 100;
  }

  runLabelPropagation(nodes, edges);
  const cycles = detectCycles(nodes, edges);
  const fanInHotspots = detectFanInHotspots(edges, 4);

  const commMap = new Map<number, { nodeCount: number; riskSum: number; suspiciousCount: number }>();
  for (const n of nodes) {
    if (!commMap.has(n.communityId)) {
      commMap.set(n.communityId, { nodeCount: 0, riskSum: 0, suspiciousCount: 0 });
    }
    const c = commMap.get(n.communityId)!;
    c.nodeCount += 1;
    c.riskSum += n.riskScore;
    if (n.riskScore >= 0.58) c.suspiciousCount += 1;
  }
  const communities = Array.from(commMap.entries())
    .map(([id, c]) => ({
      id,
      nodeCount: c.nodeCount,
      avgRisk: Math.round((c.riskSum / Math.max(1, c.nodeCount)) * 1000) / 1000,
      suspiciousCount: c.suspiciousCount,
    }))
    .sort((a, b) => b.avgRisk - a.avgRisk);

  return { nodes, edges, cycles, fanInHotspots, communities };
}

export const FEATURE_METADATA: Array<{ key: keyof Omit<NodeFeatures, 'nodeId'>; label: string; unit: string }> = [
  { key: 'logVolume', label: 'Log Transaction Volume', unit: 'log10 USD' },
  { key: 'txCountNorm', label: 'Transaction Count', unit: 'norm' },
  { key: 'inOutBalance', label: 'In/Out Balance Skew', unit: 'ratio' },
  { key: 'passThroughRatio', label: 'Pass-Through Ratio', unit: '0–1' },
  { key: 'concentrationRatio', label: 'Counterparty Concentration', unit: '0–1' },
  { key: 'velocityBurst', label: '24h Velocity Burst', unit: 'index' },
  { key: 'cycleMembership', label: 'Cycle Membership', unit: 'score' },
  { key: 'fanInRatio', label: 'Fan-In Aggregation Ratio', unit: 'ratio' },
  { key: 'chainDepth', label: 'Layering Chain Depth', unit: 'hops' },
  { key: 'neighborAvgRisk', label: 'Neighbor Structural Risk', unit: '0–1' },
  { key: 'temporalRecencyWeight', label: 'Temporal Recency Weight', unit: 'exp(-λΔt)' },
  { key: 'volumeDriftZ', label: 'Volume Drift vs Baseline', unit: 'z-score' },
  { key: 'crossBorderRatio', label: 'Cross-Border / Offshore Share', unit: '0–1' },
  { key: 'nightActivityRatio', label: 'Off-Hours Transfer Ratio', unit: '0–1' },
];

export function extractNodeFeatures(
  nodes: AccountNode[],
  edges: TransactionEdge[],
  cycles: Array<{ id: string; nodes: string[]; edgeIds: string[]; totalAmount: number }>,
  options?: { temporalDecayLambda?: number; referenceMs?: number; completeness?: number },
): NodeFeatures[] {
  const lambda = options?.temporalDecayLambda ?? 0.22; // per day
  const refMs =
    options?.referenceMs ??
    (edges.length ? Math.max(...edges.map((e) => e.epochMs)) : Date.now());
  const completeness = options?.completeness ?? 1.0;

  const activeEdges =
    completeness < 1
      ? edges.filter((_, idx) => idx % 10 < Math.round(completeness * 10))
      : edges;

  const cycleCountMap = new Map<string, number>();
  for (const c of cycles) {
    for (const id of c.nodes) {
      cycleCountMap.set(id, (cycleCountMap.get(id) ?? 0) + 1);
    }
  }

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const incident = new Map<string, TransactionEdge[]>();
  const ins = new Map<string, TransactionEdge[]>();
  const outs = new Map<string, TransactionEdge[]>();
  for (const n of nodes) {
    incident.set(n.id, []);
    ins.set(n.id, []);
    outs.set(n.id, []);
  }
  for (const e of activeEdges) {
    incident.get(e.source)?.push(e);
    incident.get(e.target)?.push(e);
    outs.get(e.source)?.push(e);
    ins.get(e.target)?.push(e);
  }

  const avgTxCount =
    nodes.reduce((sum, n) => sum + (incident.get(n.id)?.length ?? 0), 0) / Math.max(1, nodes.length);
  const avgVol =
    nodes.reduce((sum, n) => sum + n.inVolume + n.outVolume, 0) / Math.max(1, nodes.length);
  const volStd =
    Math.sqrt(
      nodes.reduce((sum, n) => sum + Math.pow(n.inVolume + n.outVolume - avgVol, 2), 0) /
        Math.max(1, nodes.length),
    ) || 1;

  // Approximate short rapid-chain depth for each node via forward edges with latency <= 4h
  const rapidOut = new Map<string, string[]>();
  for (const e of activeEdges) {
    if ((e.latencyHours !== undefined && e.latencyHours <= 4) || e.txType === 'crypto_bridge' || e.txType === 'swift') {
      if (!rapidOut.has(e.source)) rapidOut.set(e.source, []);
      rapidOut.get(e.source)!.push(e.target);
    }
  }
  const chainDepthMap = new Map<string, number>();
  for (const n of nodes) {
    let best = 0;
    const queue: Array<{ id: string; depth: number; visited: Set<string> }> = [
      { id: n.id, depth: 0, visited: new Set([n.id]) },
    ];
    let steps = 0;
    while (queue.length && steps < 30) {
      steps++;
      const cur = queue.shift()!;
      if (cur.depth > best) best = cur.depth;
      if (cur.depth >= 4) continue;
      for (const nxt of rapidOut.get(cur.id) ?? []) {
        if (!cur.visited.has(nxt)) {
          const nextSet = new Set(cur.visited);
          nextSet.add(nxt);
          queue.push({ id: nxt, depth: cur.depth + 1, visited: nextSet });
        }
      }
    }
    chainDepthMap.set(n.id, best);
  }

  return nodes.map((n) => {
    const inc = incident.get(n.id) ?? [];
    const inE = ins.get(n.id) ?? [];
    const outE = outs.get(n.id) ?? [];
    const inVol = inE.reduce((s, e) => s + e.amount, 0);
    const outVol = outE.reduce((s, e) => s + e.amount, 0);
    const totalVol = inVol + outVol;
    const maxVol = Math.max(inVol, outVol, 1);

    const logVolume = Math.log10(Math.max(10, totalVol));
    const txCountNorm = inc.length / Math.max(1, avgTxCount);
    const inOutBalance = Math.abs(inVol - outVol) / Math.max(1, totalVol);
    const passThroughRatio = inVol > 0 && outVol > 0 ? Math.min(inVol, outVol) / maxVol : 0;

    // Counterparty concentration
    const peerVol = new Map<string, number>();
    inc.forEach((e) => {
      const peer = e.source === n.id ? e.target : e.source;
      peerVol.set(peer, (peerVol.get(peer) ?? 0) + e.amount);
    });
    let maxPeer = 0;
    peerVol.forEach((v) => {
      if (v > maxPeer) maxPeer = v;
    });
    const concentrationRatio = totalVol > 0 ? maxPeer / totalVol : 0;

    // Velocity burst
    const timestamps = inc.map((e) => e.epochMs).sort((a, b) => a - b);
    let max24h = 0;
    let l = 0;
    for (let r = 0; r < timestamps.length; r++) {
      while (timestamps[r] - timestamps[l] > 24 * 3600_000) l++;
      max24h = Math.max(max24h, r - l + 1);
    }
    const velocityBurst = Math.min(4, max24h / Math.max(1, inc.length / 5));

    const cycleMembership = Math.min(1, (cycleCountMap.get(n.id) ?? 0) * 0.55);
    const distinctIn = new Set(inE.map((e) => e.source)).size;
    const distinctOut = new Set(outE.map((e) => e.target)).size;
    const fanInRatio = distinctIn / Math.max(1, distinctOut + 1);
    const chainDepth = Math.min(1, (chainDepthMap.get(n.id) ?? 0) / 4);

    // Neighbor average structural signal (offshore + shell + cycle)
    const peers = Array.from(peerVol.keys());
    const neighborAvgRisk =
      peers.length > 0
        ? peers.reduce((sum, pId) => {
            const p = nodeMap.get(pId);
            if (!p) return sum;
            const pShell = p.accountType === 'shell_entity' ? 0.55 : 0.1;
            const pOffshore = JURISDICTIONS_OFFSHORE.includes(p.jurisdiction) ? 0.45 : 0.05;
            const pCyc = (cycleCountMap.get(pId) ?? 0) > 0 ? 0.65 : 0;
            return sum + Math.min(1, (pShell + pOffshore + pCyc) / 1.4);
          }, 0) / peers.length
        : 0;

    // Temporal recency weighting exp(-lambda * ageDays)
    const temporalRecencyWeight =
      inc.length > 0
        ? inc.reduce((sum, e) => {
            const ageDays = Math.max(0, (refMs - e.epochMs) / 86400_000);
            return sum + Math.exp(-lambda * ageDays);
          }, 0) / inc.length
        : 0;

    const volumeDriftZ = Math.max(-2, Math.min(4, (totalVol - avgVol) / volStd));

    const offshoreHits = inc.filter((e) => {
      const peer = nodeMap.get(e.source === n.id ? e.target : e.source);
      return (
        JURISDICTIONS_OFFSHORE.includes(n.jurisdiction) ||
        (peer && JURISDICTIONS_OFFSHORE.includes(peer.jurisdiction)) ||
        e.txType === 'crypto_bridge'
      );
    }).length;
    const crossBorderRatio = inc.length > 0 ? offshoreHits / inc.length : 0;

    const nightHits = inc.filter((e) => {
      const h = new Date(e.epochMs).getUTCHours();
      return h < 6 || h >= 21;
    }).length;
    const nightActivityRatio = inc.length > 0 ? nightHits / inc.length : 0;

    return {
      nodeId: n.id,
      logVolume: Number(logVolume.toFixed(4)),
      txCountNorm: Number(txCountNorm.toFixed(4)),
      inOutBalance: Number(inOutBalance.toFixed(4)),
      passThroughRatio: Number(passThroughRatio.toFixed(4)),
      concentrationRatio: Number(concentrationRatio.toFixed(4)),
      velocityBurst: Number(velocityBurst.toFixed(4)),
      cycleMembership: Number(cycleMembership.toFixed(4)),
      fanInRatio: Number(fanInRatio.toFixed(4)),
      chainDepth: Number(chainDepth.toFixed(4)),
      neighborAvgRisk: Number(neighborAvgRisk.toFixed(4)),
      temporalRecencyWeight: Number(temporalRecencyWeight.toFixed(4)),
      volumeDriftZ: Number(volumeDriftZ.toFixed(4)),
      crossBorderRatio: Number(crossBorderRatio.toFixed(4)),
      nightActivityRatio: Number(nightActivityRatio.toFixed(4)),
    };
  });
}
