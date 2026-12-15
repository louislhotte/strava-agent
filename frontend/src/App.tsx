import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import {
  Activity,
  FileText,
  Flame,
  LineChart,
  PlugZap,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { fetchAuthStatus, triggerSync } from './api/client';
import { ErrorBanner, SkeletonBlocks } from './components/ui';
import { type Tab, useHashRoute } from './hooks/useHashRoute';
import type { AuthStatusResponse } from './types/api';
import { ActivitiesView } from './views/ActivitiesView';
import { OverviewView } from './views/OverviewView';

// Secondary views load on demand: Leaflet and the analytics charts stay out of the
// initial bundle until the user opens them.
const ActivityDetailView = lazy(() =>
  import('./views/ActivityDetailView').then((m) => ({ default: m.ActivityDetailView })),
);
const AnalyticsView = lazy(() =>
  import('./views/AnalyticsView').then((m) => ({ default: m.AnalyticsView })),
);
const CoachBriefView = lazy(() =>
  import('./views/CoachBriefView').then((m) => ({ default: m.CoachBriefView })),
);
const ConnectionView = lazy(() =>
  import('./views/ConnectionView').then((m) => ({ default: m.ConnectionView })),
);

interface TabConfig {
  label: string;
  title: string;
  icon: typeof Activity;
  windows: readonly number[];
  defaultWindow: number;
}

const TAB_CONFIG: Record<Tab, TabConfig> = {
  overview: {
    label: 'Overview',
    title: 'Training Overview & Load Telemetry',
    icon: Activity,
    windows: [30, 60, 90, 180],
    defaultWindow: 90,
  },
  activities: {
    label: 'Activities',
    title: 'Activities Explorer',
    icon: LineChart,
    windows: [30, 90, 180, 365],
    defaultWindow: 90,
  },
  analytics: {
    label: 'Analytics & Trends',
    title: 'Training Analytics & Trends',
    icon: ShieldCheck,
    windows: [90, 180, 365],
    defaultWindow: 180,
  },
  brief: {
    label: 'Coach Brief Export',
    title: 'Coach Brief Export',
    icon: FileText,
    windows: [7, 14, 30, 60, 90],
    defaultWindow: 30,
  },
  connection: {
    label: 'Strava Connection',
    title: 'Strava Connection & API Quota',
    icon: PlugZap,
    windows: [],
    defaultWindow: 0,
  },
};

const TAB_ORDER: Tab[] = ['overview', 'activities', 'analytics', 'brief', 'connection'];

interface OAuthNotice {
  kind: 'success' | 'error';
  message: string;
}

/** Read and strip the ?connected=1 / ?oauth_error=... params set by the OAuth callback. */
function consumeOAuthRedirect(): OAuthNotice | null {
  const params = new URLSearchParams(window.location.search);
  const connected = params.get('connected');
  const oauthError = params.get('oauth_error');
  if (!connected && !oauthError) return null;
  window.history.replaceState(null, '', `${window.location.pathname}${window.location.hash}`);
  return oauthError
    ? { kind: 'error', message: `Strava authorization was not completed: ${oauthError}` }
    : { kind: 'success', message: 'Strava connected — dashboards now use your live activities.' };
}

export function App() {
  const { route, navigate } = useHashRoute();
  const [windowByTab, setWindowByTab] = useState<Record<Tab, number>>(() => ({
    overview: TAB_CONFIG.overview.defaultWindow,
    activities: TAB_CONFIG.activities.defaultWindow,
    analytics: TAB_CONFIG.analytics.defaultWindow,
    brief: TAB_CONFIG.brief.defaultWindow,
    connection: TAB_CONFIG.connection.defaultWindow,
  }));
  const [oauthNotice, setOauthNotice] = useState<OAuthNotice | null>(consumeOAuthRedirect);
  const [refreshKey, setRefreshKey] = useState(0);
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);

  const tab = route.tab;
  const config = TAB_CONFIG[tab];
  const windowDays = windowByTab[tab];

  const refreshStatus = useCallback(() => {
    fetchAuthStatus()
      .then(setAuthStatus)
      .catch((err: unknown) => {
        console.error('Failed to load auth status:', err);
      });
  }, []);

  useEffect(() => {
    refreshStatus();
  }, [refreshStatus]);

  async function handleSync(): Promise<void> {
    setIsSyncing(true);
    setSyncError(null);
    try {
      await triggerSync();
      setRefreshKey((k) => k + 1);
      refreshStatus();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('Manual sync failed:', msg);
      setSyncError(msg);
    } finally {
      setIsSyncing(false);
    }
  }

  const athlete = authStatus?.athlete_summary ?? null;
  const quota = authStatus?.rate_limit;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      <aside className="w-64 bg-slate-950 text-slate-200 hidden md:flex flex-col border-r border-slate-800 sticky top-0 h-screen">
        <div className="h-16 flex items-center gap-3 px-6 border-b border-slate-800/80">
          <div className="w-8 h-8 rounded-lg bg-[#fc4c02] flex items-center justify-center text-white">
            <Flame className="w-5 h-5" />
          </div>
          <div>
            <div className="font-semibold text-sm text-white tracking-tight">Strava Pulse</div>
            <div className="text-[11px] text-slate-400">Deterministic Telemetry</div>
          </div>
        </div>

        <nav className="p-3 space-y-1 flex-1">
          {TAB_ORDER.map((id) => {
            const Icon = TAB_CONFIG[id].icon;
            const isActive = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => navigate({ tab: id, activityId: null })}
                aria-current={isActive ? 'page' : undefined}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#fc4c02]/15 text-[#ff7338] border border-[#fc4c02]/30'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{TAB_CONFIG[id].label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800/80 text-xs text-slate-400 space-y-2.5">
          {athlete && (
            <div className="pb-2.5 border-b border-slate-800/80">
              <div className="text-slate-200 font-medium">
                {athlete.firstname} {athlete.lastname}
              </div>
              <div className="text-[11px] text-slate-500">
                {athlete.city}, {athlete.country}
              </div>
            </div>
          )}
          <div className="flex items-center justify-between">
            <span>Zero-AI Engine</span>
            <span className="text-emerald-400 font-mono">100% Local</span>
          </div>
          <div className="flex items-center justify-between">
            <span>Rate Quota (15m)</span>
            <span className="text-slate-300 font-mono tabular-nums">
              {quota ? `${quota.short_term_usage}/${quota.short_term_limit}` : '—'}
            </span>
          </div>
        </div>
      </aside>

      <main className="flex-1 flex flex-col min-w-0">
        <header className="min-h-16 py-3 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex flex-wrap items-center justify-between gap-3 sticky top-0 z-10">
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-slate-900">{config.title}</h1>
            <p className="text-xs text-slate-500">
              {config.windows.length > 0
                ? `Last ${windowDays} days · Deterministic sports-science metrics · Zero AI calls`
                : 'OAuth2 session, data source, and Strava API v3 quota'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {config.windows.length > 0 && (
              <div
                role="group"
                aria-label="Time window"
                className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5"
              >
                {config.windows.map((days) => (
                  <button
                    key={days}
                    type="button"
                    aria-pressed={windowDays === days}
                    onClick={() => setWindowByTab((prev) => ({ ...prev, [tab]: days }))}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      windowDays === days
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {days}D
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleSync()}
              disabled={isSyncing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>{isSyncing ? 'Syncing...' : 'Refresh'}</span>
            </button>

            <button
              type="button"
              onClick={() => navigate({ tab: 'connection', activityId: null })}
              title="Manage Strava connection"
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                authStatus?.mode === 'live'
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-amber-50 text-amber-800 border-amber-200'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  authStatus?.mode === 'live' ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
              />
              {authStatus?.mode === 'live' ? 'Strava Live API' : 'Demo Mode'}
            </button>
          </div>
        </header>

        <div className="p-4 sm:p-6 lg:p-8 max-w-7xl w-full space-y-6">
          {oauthNotice && (
            <div
              role="status"
              className={`flex items-start justify-between gap-3 p-4 rounded-xl border text-sm ${
                oauthNotice.kind === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              <span>{oauthNotice.message}</span>
              <button
                type="button"
                aria-label="Dismiss"
                onClick={() => setOauthNotice(null)}
                className="cursor-pointer opacity-70 hover:opacity-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
          {syncError && <ErrorBanner message={syncError} />}

          <Suspense fallback={<SkeletonBlocks count={3} />}>
            {tab === 'overview' && (
              <OverviewView
                windowDays={windowDays}
                refreshKey={refreshKey}
                onLoaded={refreshStatus}
                onOpenActivity={(id) => navigate({ tab: 'activities', activityId: id })}
                onBrowseActivities={() => navigate({ tab: 'activities', activityId: null })}
              />
            )}

            {tab === 'activities' && route.activityId === null && (
              <ActivitiesView
                windowDays={windowDays}
                refreshKey={refreshKey}
                onLoaded={refreshStatus}
                onOpenActivity={(id) => navigate({ tab: 'activities', activityId: id })}
              />
            )}

            {tab === 'activities' && route.activityId !== null && (
              <ActivityDetailView
                activityId={route.activityId}
                refreshKey={refreshKey}
                onLoaded={refreshStatus}
                onBack={() => navigate({ tab: 'activities', activityId: null })}
              />
            )}

            {tab === 'analytics' && (
              <AnalyticsView
                windowDays={windowDays}
                refreshKey={refreshKey}
                onLoaded={refreshStatus}
                onOpenActivity={(id) => navigate({ tab: 'activities', activityId: id })}
              />
            )}

            {tab === 'brief' && (
              <CoachBriefView windowDays={windowDays} refreshKey={refreshKey} onLoaded={refreshStatus} />
            )}

            {tab === 'connection' && (
              <ConnectionView
                status={authStatus}
                onStatusChange={(next) => {
                  setAuthStatus(next);
                  setRefreshKey((k) => k + 1);
                }}
              />
            )}
          </Suspense>
        </div>
      </main>
    </div>
  );
}
