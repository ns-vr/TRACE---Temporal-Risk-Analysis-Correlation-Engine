import { LocalSocket } from './server/api.ts';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Bell,
  Briefcase,
  Database,
  FlaskConical,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  Network,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  AppStateSummary,
  AuthSession,
  NotificationItem,
  OverviewPayload,
  PublicStats,
} from './shared/types.ts';
import { api, setAuthToken, setUnauthorizedHandler } from './lib/api.ts';
import { formatRelativeTime } from './lib/format.ts';
import { TraceLogo } from './components/TraceLogo.tsx';
import { HomePage, type AppRoute } from './components/HomePage.tsx';
import { AuthView } from './components/AuthView.tsx';
import { OverviewDashboard } from './components/OverviewDashboard.tsx';
import { NetworkExplorer } from './components/NetworkExplorer.tsx';
import { ResearchLab } from './components/ResearchLab.tsx';
import { EarlyWarningView } from './components/EarlyWarningView.tsx';
import { ExplainableAIView } from './components/ExplainableAIView.tsx';
import { CasesWorkspace } from './components/CasesWorkspace.tsx';
import { DataSimulatorView } from './components/DataSimulatorView.tsx';

type ViewMode = 'home' | 'auth' | 'app';

const DASHBOARD_NAV: Array<{ id: AppRoute; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'network', label: 'Network Explorer', icon: Network },
  { id: 'lab', label: 'Research Lab', icon: FlaskConical },
  { id: 'early-warning', label: 'Early Warning', icon: Activity },
  { id: 'explain', label: 'Explainable AI', icon: Sparkles },
  { id: 'cases', label: 'Investigations', icon: Briefcase },
  { id: 'data', label: 'Datasets & Simulator', icon: Database },
];

export default function App() {
  const [view, setView] = useState<ViewMode>('home');
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [pendingRoute, setPendingRoute] = useState<AppRoute>('overview');

  const [route, setRoute] = useState<AppRoute>('overview');
  const [navOptions, setNavOptions] = useState<{ accountId?: string; caseId?: string; minRisk?: number }>({});
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [publicStats, setPublicStats] = useState<PublicStats | null>(null);
  const [session, setSession] = useState<AuthSession | null>(null);
  const [appState, setAppState] = useState<AppStateSummary | null>(null);
  const [overview, setOverview] = useState<OverviewPayload | null>(null);
  const [timeRangeHours, setTimeRangeHours] = useState(0);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [notifOpen, setNotifOpen] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [switchingDataset, setSwitchingDataset] = useState(false);

  const timeRangeRef = useRef(timeRangeHours);
  useEffect(() => {
    timeRangeRef.current = timeRangeHours;
  }, [timeRangeHours]);

  const loadPublicStats = useCallback(() => {
    api.getPublicStats().then(setPublicStats).catch(() => {});
  }, []);

  useEffect(() => {
    loadPublicStats();
  }, [loadPublicStats]);

  // Global 401 handler — clears in-memory session and returns to login screen
  useEffect(() => {
    setUnauthorizedHandler(() => {
      setAuthToken(null);
      setSession(null);
      setAppState(null);
      setOverview(null);
      setNotifications([]);
      setView('auth');
      setAuthMode('login');
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  const fetchOverview = useCallback(async (hours?: number) => {
    if (!session) return;
    const data = await api.getOverview(hours ?? timeRangeRef.current);
    setOverview(data);
  }, [session]);

  const fetchBootstrap = useCallback(async () => {
    const [st, ov, nt] = await Promise.all([
      api.getState(),
      api.getOverview(timeRangeRef.current),
      api.getNotifications(),
    ]);
    setAppState(st);
    setOverview(ov);
    setNotifications(nt.notifications);
  }, []);

  useEffect(() => {
    if (session) {
      fetchBootstrap().catch(() => {});
    }
  }, [session, fetchBootstrap]);

  // Real WebSocket connection (authenticated when session active, public stats otherwise)
  useEffect(() => {
    let ws: LocalSocket | null = null;
    let reconnectTimer = 0;
    let closed = false;

    const connect = () => {
      if (closed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const tokenParam = session?.token ? `?token=${encodeURIComponent(session.token)}` : '';
      ws = new LocalSocket(`${protocol}//${window.location.host}/ws${tokenParam}`);

      ws.onopen = () => setWsConnected(true);
      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data) as { event: string; payload: Record<string, unknown> };
          if (msg.event === 'public:stats') {
            setPublicStats(msg.payload as unknown as PublicStats);
          } else if (msg.event === 'metrics:updated' && msg.payload.metrics) {
            setOverview((prev) =>
              prev ? { ...prev, metrics: msg.payload.metrics as OverviewPayload['metrics'] } : prev,
            );
          } else if (msg.event === 'dataset:changed' && session) {
            fetchBootstrap().catch(() => {});
            loadPublicStats();
          } else if (msg.event === 'notification:created' && msg.payload.notification) {
            const ntf = msg.payload.notification as NotificationItem;
            setNotifications((prev) => {
              if (prev.some((x) => x.id === ntf.id)) return prev;
              return [ntf, ...prev].slice(0, 30);
            });
          }
        } catch {
          // ignore malformed frame
        }
      };
      ws.onclose = () => {
        setWsConnected(false);
        if (!closed) reconnectTimer = window.setTimeout(connect, 3500);
      };
      ws.onerror = () => ws?.close();
    };

    connect();
    return () => {
      closed = true;
      clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [session, fetchBootstrap, loadPublicStats]);

  const handleNavigate = useCallback(
    (nextRoute: AppRoute, options?: { accountId?: string; caseId?: string; minRisk?: number }) => {
      if (nextRoute === 'home') {
        setView('home');
        loadPublicStats();
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      if (!session) {
        setPendingRoute(nextRoute);
        setAuthMode('login');
        setView('auth');
        return;
      }
      setView('app');
      setRoute(nextRoute);
      setNavOptions(options ?? {});
      setMobileMenuOpen(false);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [session, loadPublicStats],
  );

  const handleAuthenticated = (auth: AuthSession) => {
    setAuthToken(auth.token);
    setSession(auth);
    setRoute(pendingRoute || 'overview');
    setView('app');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch {
      // clear local session even if server already expired token
    }
    setAuthToken(null);
    setSession(null);
    setAppState(null);
    setOverview(null);
    setNotifications([]);
    setNotifOpen(false);
    setView('home');
    loadPublicStats();
  };

  const handleDatasetSwitch = async (datasetId: string) => {
    if (!datasetId || datasetId === appState?.activeDatasetId) return;
    setSwitchingDataset(true);
    try {
      await api.activateDataset(datasetId);
      await fetchBootstrap();
      loadPublicStats();
    } finally {
      setSwitchingDataset(false);
    }
  };

  const handleChangeTimeRange = (hours: number) => {
    setTimeRangeHours(hours);
    fetchOverview(hours).catch(() => {});
  };

  const handleToggleLive = async (active: boolean) => {
    await api.toggleStream(active);
    fetchOverview().catch(() => {});
  };

  const handleInjectBurst = async () => {
    await api.burstTransactions(4);
    fetchOverview().catch(() => {});
  };

  const handleMarkAllRead = async () => {
    await api.markAllNotificationsRead();
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  };

  // Public Homepage
  if (view === 'home') {
    return (
      <HomePage
        stats={publicStats}
        session={session}
        onGetStarted={() => {
          setPendingRoute('overview');
          setAuthMode('register');
          setView('auth');
          window.scrollTo({ top: 0 });
        }}
        onLogin={() => {
          setPendingRoute('overview');
          setAuthMode('login');
          setView('auth');
          window.scrollTo({ top: 0 });
        }}
        onEnterDashboard={(target = 'overview') => {
          if (session) {
            setRoute(target === 'home' ? 'overview' : target);
            setView('app');
            window.scrollTo({ top: 0 });
          } else {
            setPendingRoute(target === 'home' ? 'overview' : target);
            setAuthMode('login');
            setView('auth');
          }
        }}
      />
    );
  }

  // Dedicated Login / Register Screen (also serves as guard if unauthenticated)
  if (view === 'auth' || !session) {
    return (
      <AuthView
        initialMode={authMode}
        onAuthenticated={handleAuthenticated}
        onBackHome={() => {
          setView('home');
          loadPublicStats();
        }}
      />
    );
  }

  const unreadCount = notifications.filter((n) => !n.read).length;
  const activeDatasetId = appState?.activeDatasetId ?? 'DS-SIM-DEFAULT';
  const activeDatasetName = appState?.activeDatasetName ?? 'Core Simulated Ecosystem';

  return (
    <div className="min-h-screen bg-[#090A12] text-[#F0EFF8] flex flex-col">
      {/* Protected Dashboard Top Bar */}
      <header className="sticky top-0 z-30 h-14 px-4 lg:px-6 bg-[#090A12]/95 border-b border-[#252238] flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={() => setMobileMenuOpen((v) => !v)}
            className="lg:hidden p-1.5 text-[#9292A8] hover:text-[#F0EFF8] cursor-pointer"
            aria-label="Toggle navigation"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
          <button
            onClick={() => handleNavigate('home')}
            className="cursor-pointer shrink-0"
            title="Return to TRACE homepage"
          >
            <TraceLogo size={26} showWordmark />
          </button>
        </div>

        {/* Global Dataset Selector */}
        <div className="hidden md:flex items-center gap-2 min-w-0">
          <Database className="w-3.5 h-3.5 text-[#00D5C0] shrink-0" />
          <label className="sr-only" htmlFor="global-dataset-select">Active Dataset</label>
          <select
            id="global-dataset-select"
            value={activeDatasetId}
            disabled={switchingDataset}
            onChange={(e) => handleDatasetSwitch(e.target.value)}
            className="max-w-[260px] px-2.5 py-1 rounded-lg bg-[#11121D] border border-[#252238] text-[12px] text-[#F0EFF8] focus:outline-none focus:border-[#A855F7] truncate"
          >
            {(appState?.datasets ?? []).map((ds) => (
              <option key={ds.id} value={ds.id}>
                {ds.name} ({ds.format.toUpperCase()})
              </option>
            ))}
            {(!appState?.datasets || appState.datasets.length === 0) && (
              <option value={activeDatasetId}>{activeDatasetName}</option>
            )}
          </select>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <span className="hidden xl:inline text-[12px] text-[#9292A8] whitespace-nowrap">
            {wsConnected ? 'Live stream' : 'Reconnecting'}
          </span>

          <div className="relative">
            <button
              onClick={() => setNotifOpen((v) => !v)}
              className="relative p-2 rounded-lg text-[#9292A8] hover:text-[#F0EFF8] hover:bg-[#171526] cursor-pointer"
              aria-label="Notifications"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#FF5364] text-[10px] font-mono text-[#F0EFF8] flex items-center justify-center">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>

            {notifOpen && (
              <div className="absolute right-0 mt-2 w-80 trace-surface rounded-xl p-3 shadow-2xl z-40">
                <div className="flex items-center justify-between pb-2 border-b border-[#252238] text-[12px]">
                  <span className="font-medium text-[#F0EFF8]">Alerts ({unreadCount} unread)</span>
                  <button onClick={handleMarkAllRead} className="text-[#00D5C0] hover:underline cursor-pointer">
                    Mark all read
                  </button>
                </div>
                <div className="max-h-72 overflow-y-auto divide-y divide-[#201D33] mt-1">
                  {notifications.length === 0 && (
                    <div className="py-5 text-center text-[12px] text-[#706F88]">No alerts yet.</div>
                  )}
                  {notifications.slice(0, 8).map((n) => (
                    <button
                      key={n.id}
                      onClick={() => {
                        setNotifOpen(false);
                        if (n.caseId) handleNavigate('cases', { caseId: n.caseId });
                        else if (n.accountId) handleNavigate('explain', { accountId: n.accountId });
                      }}
                      className="w-full py-2.5 text-left hover:bg-[#1E1B30]/60 px-2 rounded cursor-pointer"
                    >
                      <div className="text-[12px] font-medium text-[#F0EFF8] flex items-center justify-between gap-2">
                        <span className="truncate">{n.title}</span>
                        <span className="text-[11px] text-[#706F88] shrink-0">{formatRelativeTime(n.timestamp)}</span>
                      </div>
                      <p className="text-[11px] text-[#9292A8] mt-0.5 line-clamp-2">{n.detail}</p>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="hidden sm:flex flex-col items-end leading-tight px-1">
            <span className="text-[12px] font-medium text-[#F0EFF8] max-w-[140px] truncate">{session.user.name}</span>
            <span className="text-[10px] text-[#9292A8]">{session.user.role}</span>
          </div>

          <button
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#171526] hover:bg-[#1E1B30] border border-[#252238] text-[12px] text-[#F0EFF8] whitespace-nowrap shrink-0 cursor-pointer"
            title="Sign out"
          >
            <LogOut className="w-3.5 h-3.5 text-[#FF8C97]" />
            <span className="hidden sm:inline">Logout</span>
          </button>
        </div>
      </header>

      <div className="flex flex-1 min-h-0">
        {/* Sidebar */}
        <aside
          className={`${
            mobileMenuOpen ? 'fixed inset-y-14 left-0 z-30 flex' : 'hidden'
          } lg:flex flex-col w-60 shrink-0 bg-[#0D0D17] border-r border-[#252238] px-3 py-4`}
        >
          <div className="space-y-1">
            {DASHBOARD_NAV.map((item) => {
              const Icon = item.icon;
              const active = route === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => handleNavigate(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#171526] text-[#F0EFF8] font-medium border border-[#2D2944]'
                      : 'text-[#9292A8] hover:text-[#F0EFF8] hover:bg-[#171526]/60 border border-transparent'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#A855F7]' : 'text-[#706F88]'}`} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          <div className="mt-auto pt-4 border-t border-[#201D33] space-y-2.5">
            <button
              onClick={() => handleNavigate('home')}
              className="w-full flex items-center gap-2 px-3 py-1.5 rounded-lg text-[12px] text-[#9292A8] hover:text-[#F0EFF8] hover:bg-[#171526]/60 cursor-pointer"
            >
              <Home className="w-3.5 h-3.5" />
              <span>Public homepage</span>
            </button>
            <div className="px-2 space-y-1 text-[11px] text-[#706F88]">
              <div className="truncate">{appState?.environment ?? 'Simulated Research Sandbox'}</div>
              <div>Human review required for escalations</div>
            </div>
          </div>
        </aside>

        {/* Main Content Area */}
        <main className="flex-1 min-w-0 px-5 py-6 lg:px-8 lg:py-7 max-w-[1440px] mx-auto w-full">
          {route === 'overview' && (
            <OverviewDashboard
              overview={overview}
              activeDatasetName={activeDatasetName}
              timeRangeHours={timeRangeHours}
              onChangeTimeRange={handleChangeTimeRange}
              onToggleLive={handleToggleLive}
              onInjectBurst={handleInjectBurst}
              onNavigate={handleNavigate}
            />
          )}
          {route === 'network' && (
            <NetworkExplorer
              activeDatasetId={activeDatasetId}
              activeDatasetName={activeDatasetName}
              initialMinRisk={navOptions.minRisk ?? 0}
              initialFocusAccount={navOptions.accountId ?? ''}
              onNavigate={handleNavigate}
              onCaseCreated={() => fetchOverview().catch(() => {})}
            />
          )}
          {route === 'lab' && (
            <ResearchLab
              activeDatasetId={activeDatasetId}
              onModelActivated={() => {
                fetchOverview().catch(() => {});
              }}
              onDatasetChanged={() => {
                fetchBootstrap().catch(() => {});
                loadPublicStats();
              }}
            />
          )}
          {route === 'early-warning' && (
            <EarlyWarningView
              activeDatasetId={activeDatasetId}
              activeDatasetName={activeDatasetName}
              onNavigate={handleNavigate}
            />
          )}
          {route === 'explain' && (
            <ExplainableAIView activeDatasetId={activeDatasetId} initialAccountId={navOptions.accountId} />
          )}
          {route === 'cases' && (
            <CasesWorkspace
              activeDatasetId={activeDatasetId}
              initialCaseId={navOptions.caseId}
              onNavigate={handleNavigate}
              onUpdated={() => fetchOverview().catch(() => {})}
            />
          )}
          {route === 'data' && (
            <DataSimulatorView
              initialConfig={appState?.simulatorConfig ?? null}
              activeDatasetId={activeDatasetId}
              onDataChanged={() => {
                fetchBootstrap().catch(() => {});
                loadPublicStats();
              }}
            />
          )}
        </main>
      </div>
    </div>
  );
}
