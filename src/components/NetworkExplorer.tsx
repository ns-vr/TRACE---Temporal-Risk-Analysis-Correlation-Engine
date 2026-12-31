import React, { useCallback, useEffect, useRef, useState } from 'react';
import cytoscape, { type Core } from 'cytoscape';
import {
  Briefcase,
  Download,
  Focus,
  Image as ImageIcon,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  Search,
  Sparkles,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  AccountNode,
  GraphResponse,
  InvestigationCase,
  TransactionEdge,
} from '../shared/types.ts';
import { api } from '../lib/api.ts';
import {
  formatCurrency,
  formatPct,
  formatShortDate,
  patternLabel,
  riskColor,
  riskLabel,
} from '../lib/format.ts';
import type { AppRoute } from './HomePage.tsx';

interface NetworkExplorerProps {
  activeDatasetId?: string;
  activeDatasetName?: string;
  initialMinRisk?: number;
  initialFocusAccount?: string;
  onNavigate: (route: AppRoute, options?: { accountId?: string; caseId?: string }) => void;
  onCaseCreated: () => void;
}

interface AccountDetailPayload {
  account: AccountNode;
  incoming: TransactionEdge[];
  outgoing: TransactionEdge[];
  neighbors: AccountNode[];
  cases: InvestigationCase[];
  cycles: Array<{ id: string; nodes: string[]; edgeIds: string[]; totalAmount: number }>;
}

const COMMUNITY_COLORS = ['#00D5C0', '#A855F7', '#F49A45', '#6366F1', '#38BDF8', '#EC4899', '#84CC16'];

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function NetworkExplorer({
  activeDatasetId = 'DS-SIM-DEFAULT',
  activeDatasetName = 'Core Simulated Ecosystem',
  initialMinRisk = 0,
  initialFocusAccount = '',
  onNavigate,
  onCaseCreated,
}: NetworkExplorerProps) {
  const cyContainerRef = useRef<HTMLDivElement>(null);
  const cyRef = useRef<Core | null>(null);

  const [graphData, setGraphData] = useState<GraphResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [minRisk, setMinRisk] = useState(initialMinRisk);
  const [accountType, setAccountType] = useState('all');
  const [search, setSearch] = useState('');
  const [focusAccount, setFocusAccount] = useState(initialFocusAccount);
  const [layoutName, setLayoutName] = useState<'cose' | 'concentric' | 'breadthfirst' | 'circle'>('cose');
  const [colorMode, setColorMode] = useState<'risk' | 'community'>('risk');
  const [highlightCycles, setHighlightCycles] = useState(false);
  const [highlightFanIn, setHighlightFanIn] = useState(false);

  const [playbackPct, setPlaybackPct] = useState(100);
  const [isPlaying, setIsPlaying] = useState(false);

  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(initialFocusAccount || null);
  const [accountDetail, setAccountDetail] = useState<AccountDetailPayload | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [creatingCase, setCreatingCase] = useState(false);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [exportingFormat, setExportingFormat] = useState<'png' | 'svg' | null>(null);

  useEffect(() => {
    if (initialMinRisk > 0) setMinRisk(initialMinRisk);
  }, [initialMinRisk]);

  const loadGraph = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getGraph({
        minRisk,
        accountType,
        search: search.trim() || undefined,
        focusAccount: focusAccount || undefined,
      });
      setGraphData(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load graph.');
    } finally {
      setLoading(false);
    }
  }, [activeDatasetId, minRisk, accountType, search, focusAccount]);

  useEffect(() => {
    loadGraph();
  }, [loadGraph]);

  useEffect(() => {
    setSelectedAccountId(initialFocusAccount || null);
    setFocusAccount(initialFocusAccount || '');
  }, [activeDatasetId, initialFocusAccount]);

  // Fetch account detail when selected
  useEffect(() => {
    if (!selectedAccountId) {
      setAccountDetail(null);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    api
      .getAccountDetail(selectedAccountId)
      .then((res) => {
        if (!cancelled) setAccountDetail(res);
      })
      .catch(() => {
        if (!cancelled) setAccountDetail(null);
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedAccountId]);

  // Playback timer
  useEffect(() => {
    if (!isPlaying) return;
    const id = window.setInterval(() => {
      setPlaybackPct((prev) => {
        if (prev >= 100) {
          setIsPlaying(false);
          return 100;
        }
        return Math.min(100, prev + 4);
      });
    }, 350);
    return () => clearInterval(id);
  }, [isPlaying]);

  // Initialize / update Cytoscape graph
  useEffect(() => {
    const container = cyContainerRef.current;
    if (!container || !graphData) return;

    const { minMs, maxMs } = graphData.timeRange;
    const cutoffMs = minMs + ((maxMs - minMs) * playbackPct) / 100;

    const cycleNodeIds = new Set(graphData.cycles.flatMap((c) => c.nodes));
    const cycleEdgeIds = new Set(graphData.cycles.flatMap((c) => c.edgeIds));
    const fanInTargetIds = new Set(graphData.fanInHotspots.map((h) => h.targetId));

    const visibleEdges = graphData.edges.filter((e) => e.epochMs <= cutoffMs);
    const elements: cytoscape.ElementDefinition[] = [];

    graphData.nodes.forEach((n) => {
      const nodeCol =
        colorMode === 'community'
          ? COMMUNITY_COLORS[n.communityId % COMMUNITY_COLORS.length]
          : riskColor(n.riskScore);
      const isHighlighted =
        (highlightCycles && cycleNodeIds.has(n.id)) ||
        (highlightFanIn && fanInTargetIds.has(n.id));
      const dimmed =
        (highlightCycles && !cycleNodeIds.has(n.id)) ||
        (highlightFanIn && !fanInTargetIds.has(n.id) && !visibleEdges.some((e) => e.source === n.id && fanInTargetIds.has(e.target)));

      const size = Math.max(18, Math.min(40, 18 + n.degree * 2.2));
      elements.push({
        data: {
          id: n.id,
          label: n.id.replace('ACC-', '#'),
          color: nodeCol,
          size,
          borderColor: isHighlighted ? '#F0EFF8' : n.id === selectedAccountId ? '#F0EFF8' : '#090A12',
          borderWidth: isHighlighted || n.id === selectedAccountId ? 2.5 : 1.5,
          opacity: dimmed ? 0.22 : 1,
          shape: n.accountType === 'institution' ? 'diamond' : n.accountType === 'shell_entity' ? 'hexagon' : 'ellipse',
        },
      });
    });

    visibleEdges.forEach((e) => {
      const isCycleEdge = cycleEdgeIds.has(e.id);
      const isFanInEdge = fanInTargetIds.has(e.target);
      const edgeDim =
        (highlightCycles && !isCycleEdge) || (highlightFanIn && !isFanInEdge);
      const edgeCol = isCycleEdge
        ? '#FF5364'
        : isFanInEdge && highlightFanIn
          ? '#F49A45'
          : e.riskScore >= 0.72
            ? '#FF5364'
            : e.riskScore >= 0.56
              ? '#F49A45'
              : '#3A355A';

      elements.push({
        data: {
          id: e.id,
          source: e.source,
          target: e.target,
          color: edgeCol,
          width: isCycleEdge ? 2.6 : Math.max(1, Math.min(3, Math.log10(e.amount + 10) * 0.45)),
          opacity: edgeDim ? 0.08 : e.riskScore >= 0.56 || isCycleEdge ? 0.9 : 0.45,
        },
      });
    });

    if (cyRef.current) {
      cyRef.current.destroy();
      cyRef.current = null;
    }

    const cy = cytoscape({
      container,
      elements,
      style: [
        {
          selector: 'node',
          style: {
            'background-color': 'data(color)',
            width: 'data(size)',
            height: 'data(size)',
            shape: 'data(shape)' as cytoscape.Css.NodeShape,
            label: 'data(label)',
            color: '#D8D6EB',
            'font-family': 'JetBrains Mono, monospace',
            'font-size': '9px',
            'text-valign': 'bottom',
            'text-margin-y': 5,
            'border-color': 'data(borderColor)',
            'border-width': 'data(borderWidth)',
            opacity: 'data(opacity)' as unknown as number,
          },
        },
        {
          selector: 'edge',
          style: {
            width: 'data(width)',
            'line-color': 'data(color)',
            'target-arrow-color': 'data(color)',
            'target-arrow-shape': 'triangle',
            'arrow-scale': 0.75,
            'curve-style': 'bezier',
            opacity: 'data(opacity)' as unknown as number,
          },
        },
      ],
      layout: {
        name: layoutName,
        animate: false,
        padding: 36,
        ...(layoutName === 'cose' ? { nodeRepulsion: () => 5200, idealEdgeLength: () => 78 } : {}),
      } as cytoscape.LayoutOptions,
    });

    cy.on('tap', 'node', (evt) => {
      setSelectedAccountId(evt.target.id());
    });

    cyRef.current = cy;

    return () => {
      if (cyRef.current) {
        cyRef.current.destroy();
        cyRef.current = null;
      }
    };
  }, [graphData, layoutName, colorMode, highlightCycles, highlightFanIn, playbackPct, selectedAccountId]);

  const handleOpenCaseFromAccount = async () => {
    if (!accountDetail) return;
    setCreatingCase(true);
    try {
      const a = accountDetail.account;
      const res = await api.createCase({
        title: `Network Investigation — ${a.label}`,
        associatedAccounts: [a.id, ...accountDetail.neighbors.slice(0, 4).map((n) => n.id)],
        transactionIds: [...accountDetail.incoming, ...accountDetail.outgoing].slice(0, 8).map((e) => e.id),
        patternType: a.patternTag === 'normal' ? 'rapid_passthrough' : a.patternTag,
        supportingEvidence: [
          `Escalated from Network Explorer inspection (risk ${formatPct(a.riskScore, 0)}, uncertainty ±${formatPct(a.uncertainty, 0)}).`,
          `Counterparty concentration: ${formatPct(a.concentrationRatio, 0)}, pass-through ratio: ${formatPct(a.passThroughRatio, 0)}.`,
        ],
      });
      onCaseCreated();
      onNavigate('cases', { caseId: res.caseItem.id });
    } finally {
      setCreatingCase(false);
    }
  };

  const handleExportPng = async () => {
    const cy = cyRef.current;
    if (!cy || !graphData || graphData.nodes.length === 0) return;
    setExportingFormat('png');
    setExportStatus(null);
    try {
      const rawBlob = await cy.png({
        output: 'blob-promise',
        full: true,
        scale: 3,
        bg: '#090A12',
        maxWidth: 4200,
        maxHeight: 2800,
      });

      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const url = URL.createObjectURL(rawBlob);
        const image = new Image();
        image.onload = () => {
          URL.revokeObjectURL(url);
          resolve(image);
        };
        image.onerror = () => {
          URL.revokeObjectURL(url);
          reject(new Error('Could not decode rendered graph PNG.'));
        };
        image.src = url;
      });

      const pad = 72;
      const headerH = 160;
      const footerH = 96;
      const canvasW = Math.max(1800, img.width + pad * 2);
      const canvasH = Math.max(1100, img.height + headerH + footerH + pad);

      const canvas = document.createElement('canvas');
      canvas.width = canvasW;
      canvas.height = canvasH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context unavailable.');

      // Background
      ctx.fillStyle = '#090A12';
      ctx.fillRect(0, 0, canvasW, canvasH);

      // Subtle header surface
      ctx.fillStyle = '#11121D';
      ctx.fillRect(0, 0, canvasW, headerH);
      ctx.fillStyle = '#252238';
      ctx.fillRect(0, headerH - 2, canvasW, 2);

      // Header text
      ctx.fillStyle = '#A855F7';
      ctx.font = '600 22px "JetBrains Mono", monospace';
      ctx.fillText('TRACE  ·  EXECUTIVE NETWORK SNAPSHOT', pad, 58);

      ctx.fillStyle = '#F0EFF8';
      ctx.font = '600 42px "Outfit", "Plus Jakarta Sans", sans-serif';
      ctx.fillText(activeDatasetName, pad, 114);

      const utc = new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
      const statsLine = `${graphData.nodes.length} accounts   ·   ${graphData.edges.length} transfers   ·   ${graphData.cycles.length} cycles   ·   ${graphData.fanInHotspots.length} fan-in hotspots   ·   ${utc}`;
      ctx.fillStyle = '#9292A8';
      ctx.font = '500 22px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText(statsLine, canvasW - pad, 108);
      ctx.textAlign = 'left';

      // Draw graph centered
      const drawX = Math.round((canvasW - img.width) / 2);
      const drawY = headerH + Math.round((canvasH - headerH - footerH - img.height) / 2);
      ctx.drawImage(img, drawX, drawY);

      // Footer legend bar
      const footerY = canvasH - footerH;
      ctx.fillStyle = '#11121D';
      ctx.fillRect(0, footerY, canvasW, footerH);
      ctx.fillStyle = '#252238';
      ctx.fillRect(0, footerY, canvasW, 2);

      const legendItems =
        colorMode === 'community'
          ? [
              { label: 'Community C1', color: '#00D5C0' },
              { label: 'Community C2', color: '#A855F7' },
              { label: 'Community C3', color: '#F49A45' },
              { label: 'Community C4', color: '#6366F1' },
              { label: 'Cycle Edge', color: '#FF5364' },
            ]
          : [
              { label: 'Nominal Risk', color: '#00D5C0' },
              { label: 'Elevated Risk', color: '#A855F7' },
              { label: 'High Risk', color: '#F49A45' },
              { label: 'Critical Risk / Cycle', color: '#FF5364' },
            ];

      let lx = pad;
      const ly = footerY + 56;
      ctx.font = '500 22px "Plus Jakarta Sans", sans-serif';
      for (const item of legendItems) {
        ctx.fillStyle = item.color;
        ctx.beginPath();
        ctx.arc(lx + 10, ly - 7, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#D8D6EB';
        ctx.fillText(item.label, lx + 30, ly);
        lx += ctx.measureText(item.label).width + 78;
      }

      ctx.fillStyle = '#706F88';
      ctx.textAlign = 'right';
      ctx.font = '500 20px "JetBrains Mono", monospace';
      ctx.fillText(`Layout: ${layoutName} · Color: ${colorMode} · Window: ${playbackPct}%`, canvasW - pad, ly);
      ctx.textAlign = 'left';

      const finalBlob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encoding failed.'))), 'image/png', 1);
      });

      const safeId = activeDatasetId.replace(/[^a-zA-Z0-9_-]/g, '_');
      triggerBlobDownload(finalBlob, `trace-network-${safeId}.png`);
      setExportStatus(`Exported high-resolution PNG (${canvasW}×${canvasH}px).`);
    } catch (err) {
      setExportStatus(err instanceof Error ? err.message : 'PNG export failed.');
    } finally {
      setExportingFormat(null);
    }
  };

  const handleExportSvg = () => {
    const cy = cyRef.current;
    if (!cy || !graphData || graphData.nodes.length === 0) return;
    setExportingFormat('svg');
    setExportStatus(null);
    try {
      const nodes = cy.nodes();
      const edges = cy.edges();
      if (nodes.length === 0) throw new Error('No nodes available to export.');

      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      nodes.forEach((n) => {
        const p = n.position();
        const r = Number(n.data('size') ?? 24) / 2;
        minX = Math.min(minX, p.x - r - 28);
        minY = Math.min(minY, p.y - r - 28);
        maxX = Math.max(maxX, p.x + r + 28);
        maxY = Math.max(maxY, p.y + r + 40);
      });

      const graphW = Math.max(600, maxX - minX);
      const graphH = Math.max(420, maxY - minY);
      const pad = 48;
      const headerH = 92;
      const footerH = 58;
      const totalW = Math.max(1200, Math.ceil(graphW + pad * 2));
      const totalH = Math.ceil(graphH + headerH + footerH + pad);
      const offsetX = Math.round((totalW - graphW) / 2 - minX);
      const offsetY = Math.round(headerH + pad / 2 - minY);

      const markerColors = new Set<string>();
      edges.forEach((e) => {
        markerColors.add(String(e.data('color') ?? '#3A355A'));
      });

      const defs: string[] = [];
      const markerMap = new Map<string, string>();
      let mIdx = 0;
      markerColors.forEach((col) => {
        const mid = `arr-${mIdx++}`;
        markerMap.set(col, mid);
        defs.push(
          `<marker id="${mid}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="${escapeXml(col)}"/></marker>`,
        );
      });

      const nodePosMap = new Map<string, { x: number; y: number; r: number }>();
      nodes.forEach((n) => {
        const p = n.position();
        nodePosMap.set(n.id(), {
          x: p.x + offsetX,
          y: p.y + offsetY,
          r: Number(n.data('size') ?? 24) / 2,
        });
      });

      const edgeSvgs: string[] = [];
      edges.forEach((e) => {
        const src = nodePosMap.get(e.source().id());
        const tgt = nodePosMap.get(e.target().id());
        if (!src || !tgt) return;
        const dx = tgt.x - src.x;
        const dy = tgt.y - src.y;
        const dist = Math.hypot(dx, dy) || 1;
        const ux = dx / dist;
        const uy = dy / dist;
        const x1 = src.x + ux * (src.r + 2);
        const y1 = src.y + uy * (src.r + 2);
        const x2 = tgt.x - ux * (tgt.r + 6);
        const y2 = tgt.y - uy * (tgt.r + 6);
        const col = String(e.data('color') ?? '#3A355A');
        const width = Number(e.data('width') ?? 1.4).toFixed(2);
        const opacity = Number(e.data('opacity') ?? 0.5).toFixed(2);
        const mid = markerMap.get(col) ?? 'arr-0';
        edgeSvgs.push(
          `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${escapeXml(col)}" stroke-width="${width}" stroke-opacity="${opacity}" marker-end="url(#${mid})"/>`,
        );
      });

      const nodeSvgs: string[] = [];
      nodes.forEach((n) => {
        const pos = nodePosMap.get(n.id());
        if (!pos) return;
        const col = String(n.data('color') ?? '#00D5C0');
        const stroke = String(n.data('borderColor') ?? '#090A12');
        const strokeW = Number(n.data('borderWidth') ?? 1.5);
        const opacity = Number(n.data('opacity') ?? 1);
        const shape = String(n.data('shape') ?? 'ellipse');
        const label = escapeXml(String(n.data('label') ?? n.id()));

        let glyph = '';
        if (shape === 'diamond') {
          const pts = `${pos.x},${pos.y - pos.r} ${pos.x + pos.r},${pos.y} ${pos.x},${pos.y + pos.r} ${pos.x - pos.r},${pos.y}`;
          glyph = `<polygon points="${pts}" fill="${escapeXml(col)}" stroke="${escapeXml(stroke)}" stroke-width="${strokeW}"/>`;
        } else if (shape === 'hexagon') {
          const pts = Array.from({ length: 6 }, (_, i) => {
            const ang = (Math.PI / 3) * i - Math.PI / 6;
            return `${(pos.x + Math.cos(ang) * pos.r).toFixed(1)},${(pos.y + Math.sin(ang) * pos.r).toFixed(1)}`;
          }).join(' ');
          glyph = `<polygon points="${pts}" fill="${escapeXml(col)}" stroke="${escapeXml(stroke)}" stroke-width="${strokeW}"/>`;
        } else {
          glyph = `<circle cx="${pos.x.toFixed(1)}" cy="${pos.y.toFixed(1)}" r="${pos.r.toFixed(1)}" fill="${escapeXml(col)}" stroke="${escapeXml(stroke)}" stroke-width="${strokeW}"/>`;
        }

        nodeSvgs.push(
          `<g opacity="${opacity.toFixed(2)}">${glyph}<text x="${pos.x.toFixed(1)}" y="${(pos.y + pos.r + 12).toFixed(1)}" fill="#D8D6EB" font-family="JetBrains Mono, monospace" font-size="9" text-anchor="middle">${label}</text></g>`,
        );
      });

      const utc = new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
      const legendItems =
        colorMode === 'community'
          ? [
              { label: 'Community C1', color: '#00D5C0' },
              { label: 'Community C2', color: '#A855F7' },
              { label: 'Community C3', color: '#F49A45' },
              { label: 'Community C4', color: '#6366F1' },
            ]
          : [
              { label: 'Nominal', color: '#00D5C0' },
              { label: 'Elevated', color: '#A855F7' },
              { label: 'High', color: '#F49A45' },
              { label: 'Critical / Cycle', color: '#FF5364' },
            ];

      let lx = 36;
      const ly = totalH - 24;
      const legendSvgs = legendItems.map((it) => {
        const chunk = `<circle cx="${lx}" cy="${ly - 4}" r="5.5" fill="${it.color}"/><text x="${lx + 12}" y="${ly}" fill="#D8D6EB" font-family="Plus Jakarta Sans, sans-serif" font-size="12">${escapeXml(it.label)}</text>`;
        lx += it.label.length * 8 + 44;
        return chunk;
      });

      const svgDoc = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${totalH}" viewBox="0 0 ${totalW} ${totalH}">
  <defs>${defs.join('')}</defs>
  <rect width="${totalW}" height="${totalH}" fill="#090A12"/>
  <rect width="${totalW}" height="${headerH}" fill="#11121D"/>
  <line x1="0" y1="${headerH}" x2="${totalW}" y2="${headerH}" stroke="#252238" stroke-width="1"/>
  <text x="36" y="34" fill="#A855F7" font-family="JetBrains Mono, monospace" font-size="12" font-weight="600">TRACE  ·  VECTOR NETWORK GRAPH</text>
  <text x="36" y="66" fill="#F0EFF8" font-family="Outfit, Plus Jakarta Sans, sans-serif" font-size="24" font-weight="600">${escapeXml(activeDatasetName)}</text>
  <text x="${totalW - 36}" y="62" fill="#9292A8" font-family="JetBrains Mono, monospace" font-size="12" text-anchor="end">${graphData.nodes.length} accounts · ${graphData.edges.length} transfers · ${graphData.cycles.length} cycles · ${graphData.fanInHotspots.length} hotspots · ${escapeXml(utc)}</text>
  <g>${edgeSvgs.join('')}</g>
  <g>${nodeSvgs.join('')}</g>
  <rect y="${totalH - footerH}" width="${totalW}" height="${footerH}" fill="#11121D"/>
  <line x1="0" y1="${totalH - footerH}" x2="${totalW}" y2="${totalH - footerH}" stroke="#252238" stroke-width="1"/>
  <g>${legendSvgs.join('')}</g>
  <text x="${totalW - 36}" y="${ly}" fill="#706F88" font-family="JetBrains Mono, monospace" font-size="11" text-anchor="end">Layout: ${escapeXml(layoutName)} · Color: ${escapeXml(colorMode)} · Window: ${playbackPct}%</text>
</svg>`;

      const blob = new Blob([svgDoc], { type: 'image/svg+xml;charset=utf-8' });
      const safeId = activeDatasetId.replace(/[^a-zA-Z0-9_-]/g, '_');
      triggerBlobDownload(blob, `trace-network-${safeId}.svg`);
      setExportStatus('Exported scalable vector SVG for executive summary.');
    } catch (err) {
      setExportStatus(err instanceof Error ? err.message : 'SVG export failed.');
    } finally {
      setExportingFormat(null);
    }
  };

  return (
    <div className="space-y-4 pb-8">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[26px] font-semibold tracking-[-0.02em] text-[#F0EFF8]">
            Network Explorer
          </h1>
          <p className="text-[13px] text-[#9292A8] mt-1">
            {activeDatasetName} · {graphData?.nodes.length ?? 0} accounts · {graphData?.edges.length ?? 0} transfers · {graphData?.cycles.length ?? 0} cycles · {graphData?.fanInHotspots.length ?? 0} fan-in hotspots
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[12px]">
          <button
            onClick={() => setHighlightCycles((v) => !v)}
            className={`px-3 py-1.5 rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              highlightCycles
                ? 'bg-[#FF5364]/15 border-[#FF5364] text-[#FF8C97]'
                : 'bg-[#171526] border-[#252238] text-[#D8D6EB] hover:bg-[#1E1B30]'
            }`}
          >
            Highlight cycles ({graphData?.cycles.length ?? 0})
          </button>
          <button
            onClick={() => setHighlightFanIn((v) => !v)}
            className={`px-3 py-1.5 rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              highlightFanIn
                ? 'bg-[#F49A45]/15 border-[#F49A45] text-[#F8B778]'
                : 'bg-[#171526] border-[#252238] text-[#D8D6EB] hover:bg-[#1E1B30]'
            }`}
          >
            Fan-in hotspots ({graphData?.fanInHotspots.length ?? 0})
          </button>
          <button
            onClick={() => setColorMode((m) => (m === 'risk' ? 'community' : 'risk'))}
            className="px-3 py-1.5 rounded-lg bg-[#171526] border border-[#252238] text-[#D8D6EB] hover:bg-[#1E1B30] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Color: {colorMode === 'risk' ? 'Risk score' : 'Community'}
          </button>
          <button
            onClick={handleExportPng}
            disabled={loading || !graphData || graphData.nodes.length === 0 || exportingFormat !== null}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#171526] hover:bg-[#1E1B30] border border-[#34304E] text-[#F0EFF8] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            title="Export high-resolution 3x PNG for executive summaries"
          >
            <ImageIcon className="w-3.5 h-3.5 text-[#00D5C0]" />
            {exportingFormat === 'png' ? 'Rendering...' : 'Export PNG'}
          </button>
          <button
            onClick={handleExportSvg}
            disabled={loading || !graphData || graphData.nodes.length === 0 || exportingFormat !== null}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#171526] hover:bg-[#1E1B30] border border-[#34304E] text-[#F0EFF8] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            title="Export scalable vector SVG for executive summaries"
          >
            <Download className="w-3.5 h-3.5 text-[#A855F7]" />
            {exportingFormat === 'svg' ? 'Building...' : 'Export SVG'}
          </button>
        </div>
      </div>

      {exportStatus && (
        <div className="px-4 py-2 rounded-lg bg-[#11121D] border border-[#34304E] text-[12px] text-[#B5F7EE] flex items-center justify-between">
          <span>{exportStatus}</span>
          <button onClick={() => setExportStatus(null)} className="text-[#706F88] hover:text-[#F0EFF8] cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="trace-panel rounded-xl p-3.5 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[180px] max-w-[260px]">
          <Search className="w-3.5 h-3.5 text-[#706F88] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search account ID or name..."
            className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#090A12] border border-[#252238] text-[13px] text-[#F0EFF8] placeholder:text-[#62627A] focus:outline-none focus:border-[#A855F7]"
          />
        </div>

        <select
          value={accountType}
          onChange={(e) => setAccountType(e.target.value)}
          className="px-3 py-1.5 rounded-lg bg-[#090A12] border border-[#252238] text-[13px] text-[#F0EFF8] focus:outline-none focus:border-[#A855F7]"
        >
          <option value="all">All entity types</option>
          <option value="individual">Individuals</option>
          <option value="business">Businesses</option>
          <option value="shell_entity">Shell entities</option>
          <option value="bank_account">Bank accounts</option>
          <option value="institution">Institutions</option>
        </select>

        <select
          value={layoutName}
          onChange={(e) => setLayoutName(e.target.value as typeof layoutName)}
          className="px-3 py-1.5 rounded-lg bg-[#090A12] border border-[#252238] text-[13px] text-[#F0EFF8] focus:outline-none focus:border-[#A855F7]"
        >
          <option value="cose">Force-directed (CoSE)</option>
          <option value="concentric">Concentric rings</option>
          <option value="breadthfirst">Layered hierarchy</option>
          <option value="circle">Circular ring</option>
        </select>

        <div className="flex items-center gap-2 text-[12px] text-[#9292A8]">
          <span>Min risk</span>
          <input
            type="range"
            min={0}
            max={0.85}
            step={0.05}
            value={minRisk}
            onChange={(e) => setMinRisk(Number(e.target.value))}
            className="w-24 accent-[#A855F7]"
          />
          <span className="font-mono text-[#F0EFF8] w-9 tabular-nums">{Math.round(minRisk * 100)}%</span>
        </div>

        {focusAccount && (
          <button
            onClick={() => setFocusAccount('')}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#A855F7]/20 border border-[#A855F7]/50 text-[12px] text-[#E4C7FF] cursor-pointer"
          >
            Ego: {focusAccount}
            <X className="w-3 h-3" />
          </button>
        )}

        <button
          onClick={() => {
            setMinRisk(0);
            setAccountType('all');
            setSearch('');
            setFocusAccount('');
            setHighlightCycles(false);
            setHighlightFanIn(false);
            setPlaybackPct(100);
          }}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[12px] text-[#9292A8] hover:text-[#F0EFF8] cursor-pointer ml-auto"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset
        </button>
      </div>

      {/* Main Split: Graph Canvas + Account Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        <div className={`${selectedAccountId ? 'xl:col-span-8' : 'xl:col-span-12'} trace-surface rounded-xl overflow-hidden flex flex-col min-h-[540px]`}>
          <div className="relative flex-1 bg-[#0B0C16]">
            {loading && (
              <div className="absolute inset-0 flex items-center justify-center bg-[#0B0C16]/80 z-10 text-[13px] text-[#9292A8]">
                Loading graph topology...
              </div>
            )}
            {error && (
              <div className="absolute inset-0 flex items-center justify-center bg-[#0B0C16] z-10 text-[13px] text-[#FF5364]">
                {error}
              </div>
            )}
            <div ref={cyContainerRef} className="w-full h-[500px]" />

            {/* Zoom Controls */}
            <div className="absolute bottom-3 left-3 flex items-center gap-1 bg-[#11121D]/90 border border-[#252238] rounded-lg p-1">
              <button
                onClick={() => cyRef.current?.zoom(cyRef.current.zoom() * 1.25)}
                className="p-1.5 text-[#9292A8] hover:text-[#F0EFF8] cursor-pointer"
                title="Zoom in"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => cyRef.current?.zoom(cyRef.current.zoom() * 0.8)}
                className="p-1.5 text-[#9292A8] hover:text-[#F0EFF8] cursor-pointer"
                title="Zoom out"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => cyRef.current?.fit(undefined, 32)}
                className="p-1.5 text-[#9292A8] hover:text-[#F0EFF8] cursor-pointer"
                title="Fit graph"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Minimal Legend */}
            <div className="absolute top-3 left-3 flex flex-wrap items-center gap-3 text-[11px] text-[#B3B1C8] bg-[#11121D]/88 border border-[#252238] rounded-lg px-3 py-1.5">
              <span>Nominal (#00D5C0)</span>
              <span>·</span>
              <span>Elevated (#A855F7)</span>
              <span>·</span>
              <span>High (#F49A45)</span>
              <span>·</span>
              <span>Critical (#FF5364)</span>
            </div>
          </div>

          {/* Transaction Timeline Playback Bar */}
          <div className="px-4 py-3 border-t border-[#252238] bg-[#11121D] flex flex-wrap items-center gap-4">
            <button
              onClick={() => {
                if (playbackPct >= 100) setPlaybackPct(8);
                setIsPlaying((p) => !p);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-[#171526] border border-[#2D2944] text-[12px] text-[#F0EFF8] cursor-pointer shrink-0"
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5 text-[#00D5C0]" /> : <Play className="w-3.5 h-3.5 text-[#A855F7]" />}
              {isPlaying ? 'Pause' : 'Play timeline'}
            </button>
            <input
              type="range"
              min={10}
              max={100}
              value={playbackPct}
              onChange={(e) => {
                setIsPlaying(false);
                setPlaybackPct(Number(e.target.value));
              }}
              className="flex-1 min-w-[160px] accent-[#00D5C0]"
            />
            <span className="font-mono text-[12px] text-[#9292A8] tabular-nums shrink-0">
              {playbackPct}% window observed
            </span>
          </div>
        </div>

        {/* Account Detail Drawer */}
        {selectedAccountId && (
          <div className="xl:col-span-4 trace-surface rounded-xl p-5 flex flex-col max-h-[560px] overflow-y-auto">
            <div className="flex items-start justify-between gap-2 pb-4 border-b border-[#252238]">
              <div>
                <div className="font-mono text-[12px] text-[#9292A8]">{selectedAccountId}</div>
                <h2 className="font-display text-[18px] font-semibold text-[#F0EFF8] mt-0.5">
                  {accountDetail?.account.label ?? 'Loading...'}
                </h2>
                {accountDetail && (
                  <p className="text-[12px] text-[#9292A8] mt-0.5">
                    {accountDetail.account.accountType.replace('_', ' ')} · {accountDetail.account.institution} · {accountDetail.account.jurisdiction}
                  </p>
                )}
              </div>
              <button
                onClick={() => setSelectedAccountId(null)}
                className="p-1 text-[#9292A8] hover:text-[#F0EFF8] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {detailLoading && <div className="py-10 text-center text-[13px] text-[#9292A8]">Inspecting account...</div>}

            {!detailLoading && accountDetail && (
              <div className="space-y-5 pt-4">
                <div className="grid grid-cols-2 gap-3">
                  <div className="p-3 rounded-lg bg-[#11121D] border border-[#252238]">
                    <div className="text-[11px] text-[#9292A8]">Risk score</div>
                    <div
                      className="font-mono text-[20px] font-semibold tabular-nums mt-0.5"
                      style={{ color: riskColor(accountDetail.account.riskScore) }}
                    >
                      {formatPct(accountDetail.account.riskScore, 1)}
                    </div>
                    <div className="text-[11px] text-[#706F88]">
                      {riskLabel(accountDetail.account.riskLevel)} · ±{formatPct(accountDetail.account.uncertainty, 1)}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-[#11121D] border border-[#252238]">
                    <div className="text-[11px] text-[#9292A8]">Pattern tag</div>
                    <div className="text-[14px] font-medium text-[#F0EFF8] mt-1">
                      {patternLabel(accountDetail.account.patternTag)}
                    </div>
                    <div className="text-[11px] text-[#706F88]">
                      Community C{accountDetail.account.communityId + 1}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-y-2.5 text-[12px] tabular-nums">
                  <span className="text-[#9292A8]">Incoming volume</span>
                  <span className="text-right font-mono text-[#F0EFF8]">{formatCurrency(accountDetail.account.inVolume)}</span>
                  <span className="text-[#9292A8]">Outgoing volume</span>
                  <span className="text-right font-mono text-[#F0EFF8]">{formatCurrency(accountDetail.account.outVolume)}</span>
                  <span className="text-[#9292A8]">Pass-through ratio</span>
                  <span className="text-right font-mono text-[#F0EFF8]">{formatPct(accountDetail.account.passThroughRatio, 0)}</span>
                  <span className="text-[#9292A8]">Concentration</span>
                  <span className="text-right font-mono text-[#F0EFF8]">{formatPct(accountDetail.account.concentrationRatio, 0)}</span>
                  <span className="text-[#9292A8]">Velocity burst</span>
                  <span className="text-right font-mono text-[#F0EFF8]">{accountDetail.account.velocityScore.toFixed(2)}×</span>
                  <span className="text-[#9292A8]">Connected peers</span>
                  <span className="text-right font-mono text-[#F0EFF8]">{accountDetail.neighbors.length}</span>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => setFocusAccount(accountDetail.account.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#11121D] hover:bg-[#1E1B30] border border-[#2D2944] text-[12px] text-[#F0EFF8] cursor-pointer"
                  >
                    <Focus className="w-3.5 h-3.5 text-[#00D5C0]" />
                    Isolate ego
                  </button>
                  <button
                    onClick={() => onNavigate('explain', { accountId: accountDetail.account.id })}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#11121D] hover:bg-[#1E1B30] border border-[#2D2944] text-[12px] text-[#F0EFF8] cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#A855F7]" />
                    Explain in XAI
                  </button>
                  <button
                    onClick={handleOpenCaseFromAccount}
                    disabled={creatingCase}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#A855F7] hover:bg-[#9333EA] text-[12px] text-[#F0EFF8] font-medium cursor-pointer disabled:opacity-60"
                  >
                    <Briefcase className="w-3.5 h-3.5" />
                    {creatingCase ? 'Opening...' : 'Open case'}
                  </button>
                </div>

                <div>
                  <h3 className="text-[12px] font-medium text-[#9292A8] mb-2">
                    Recent transfers ({accountDetail.incoming.length + accountDetail.outgoing.length})
                  </h3>
                  <div className="divide-y divide-[#201D33]">
                    {[...accountDetail.incoming.slice(0, 3), ...accountDetail.outgoing.slice(0, 3)]
                      .sort((a, b) => b.epochMs - a.epochMs)
                      .slice(0, 6)
                      .map((tx) => {
                        const isIn = tx.target === accountDetail.account.id;
                        return (
                          <div key={tx.id} className="py-2 flex items-center justify-between text-[12px]">
                            <div className="min-w-0">
                              <div className="font-mono text-[#F0EFF8] truncate">
                                {isIn ? `← ${tx.source}` : `→ ${tx.target}`}
                              </div>
                              <div className="text-[11px] text-[#706F88]">
                                {tx.txType} · {formatShortDate(tx.timestamp)}
                              </div>
                            </div>
                            <span className="font-mono tabular-nums" style={{ color: isIn ? '#00D5C0' : '#F49A45' }}>
                              {isIn ? '+' : '-'}{formatCurrency(tx.amount)}
                            </span>
                          </div>
                        );
                      })}
                  </div>
                </div>

                {accountDetail.cases.length > 0 && (
                  <div className="pt-2 border-t border-[#252238]">
                    <h3 className="text-[12px] font-medium text-[#9292A8] mb-2">Associated investigations</h3>
                    <div className="space-y-1.5">
                      {accountDetail.cases.map((c) => (
                        <button
                          key={c.id}
                          onClick={() => onNavigate('cases', { caseId: c.id })}
                          className="w-full text-left px-3 py-2 rounded-lg bg-[#11121D] border border-[#252238] hover:border-[#A855F7]/60 text-[12px] cursor-pointer"
                        >
                          <div className="font-medium text-[#F0EFF8]">{c.id} · {c.status}</div>
                          <div className="text-[#9292A8] truncate">{c.title}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
