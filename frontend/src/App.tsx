import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  FileText,
  Flame,
  LineChart,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import { fetchAuthStatus, fetchDashboard, triggerSync } from './api/client';
import { AthleteTotalsStrip } from './components/AthleteTotalsStrip';
import { FeedbackPanel } from './components/FeedbackPanel';
import { KpiStrip } from './components/KpiStrip';
import { PmcChart } from './components/PmcChart';
import { VolumeAndZonesCharts } from './components/VolumeAndZonesCharts';
import type { AuthStatusResponse, DashboardResponse } from './types/api';
import {
  formatDateShort,
  formatDuration,
  formatPaceFromSpeed,
  getSportBadgeClasses,
} from './utils/format';

type NavTab = 'overview' | 'activities' | 'analytics' | 'brief';
const WINDOW_OPTIONS = [30, 60, 90, 180] as const;

export function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [windowDays, setWindowDays] = useState<number>(90);
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [dashboard, setDashboard] = useState<DashboardResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadOverview = useCallback(async (days: number) => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const [status, dash] = await Promise.all([fetchAuthStatus(), fetchDashboard(days)]);
      setAuthStatus(status);
      setDashboard(dash);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('Failed to load dashboard data:', msg);
      setErrorMessage(msg);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview(windowDays);
  }, [windowDays, loadOverview]);

  async function handleSync(): Promise<void> {
    setIsSyncing(true);
    setErrorMessage(null);
    try {
      await triggerSync();
      await loadOverview(windowDays);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('Manual sync failed:', msg);
      setErrorMessage(msg);
    } finally {
      setIsSyncing(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      <aside className="w-64 bg-slate-950 text-slate-100 flex flex-col border-r border-slate-800 shrink-0">
        <div className="px-6 py-5 border-b border-slate-800/80 flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#fc4c02] flex items-center justify-center shadow-sm">
            <Flame className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="font-semibold text-sm tracking-tight text-white">Strava Pulse</div>
            <div className="text-[11px] text-slate-400">Deterministic Telemetry</div>
          </div>
        </div>

        <nav className="p-3 space-y-1 flex-1">
          {(
            [
              { id: 'overview', label: 'Overview', icon: Activity },
              { id: 'activities', label: 'Activities', icon: LineChart },
              { id: 'analytics', label: 'Analytics & Trends', icon: ShieldCheck },
              { id: 'brief', label: 'Coach Brief Export', icon: FileText },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#fc4c02]/15 text-[#ff7338] border border-[#fc4c02]/30'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800/80 text-xs text-slate-400 space-y-2.5">
          {dashboard && (
            <div className="pb-2.5 border-b border-slate-800/80">
              <div className="text-slate-200 font-medium">
                {dashboard.athlete.firstname} {dashboard.athlete.lastname}
              </div>
              <div className="text-[11px] text-slate-500">
                {dashboard.athlete.city}, {dashboard.athlete.country}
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
              {authStatus
                ? `${authStatus.rate_limit.short_term_usage}/${authStatus.rate_limit.short_term_limit}`
                : '0/200'}
            </span>
          </div>
        </div>
      </aside>

      <main className="flex-1 flex flex-col min-w-0">
        <header className="min-h-16 py-3 bg-white border-b border-slate-200 px-6 lg:px-8 flex flex-wrap items-center justify-between gap-3 sticky top-0 z-10">
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-slate-900">
              {activeTab === 'overview' && 'Training Overview & Load Telemetry'}
              {activeTab === 'activities' && 'Activities Explorer'}
              {activeTab === 'analytics' && 'Training Analytics & Trends'}
              {activeTab === 'brief' && 'Coach Brief Export'}
            </h1>
            <p className="text-xs text-slate-500">
              {dashboard
                ? `Last ${windowDays} days · Deterministic sports-science metrics · Zero AI calls`
                : 'Loading Strava telemetry...'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              {WINDOW_OPTIONS.map((days) => (
                <button
                  key={days}
                  type="button"
                  onClick={() => setWindowDays(days)}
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

            <button
              type="button"
              onClick={() => void handleSync()}
              disabled={isSyncing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>{isSyncing ? 'Syncing...' : 'Refresh'}</span>
            </button>

            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-amber-50 text-amber-800 border border-amber-200">
              <span
                className={`w-2 h-2 rounded-full ${
                  authStatus?.mode === 'live' ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
              />
              {authStatus?.mode === 'live' ? 'Strava Live API' : 'Demo Mode'}
            </span>
          </div>
        </header>

        <div className="p-6 lg:p-8 max-w-7xl w-full space-y-6">
          {errorMessage && (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm">
              <strong>API Error:</strong> {errorMessage}
            </div>
          )}

          {isLoading && !dashboard && (
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-4">
              {Array.from({ length: 5 }).map((_, i) => (
                <div
                  key={i}
                  className="h-28 rounded-xl bg-white border border-slate-200 animate-pulse"
                />
              ))}
            </div>
          )}

          {dashboard && activeTab === 'overview' && (
            <>
              <KpiStrip kpis={dashboard.kpis} />
              <PmcChart data={dashboard.pmc_series} />
              <VolumeAndZonesCharts
                weeklyVolume={dashboard.weekly_volume}
                zones={dashboard.zone_distribution}
                kpis={dashboard.kpis}
              />
              <FeedbackPanel feedback={dashboard.feedback} kpis={dashboard.kpis} />
              <AthleteTotalsStrip stats={dashboard.stats} />

              {/* Recent Sessions Table */}
              <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">Recent Sessions</h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Latest recorded workouts contributing to current fitness & fatigue
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('activities')}
                    className="text-xs font-medium text-[#fc4c02] hover:text-[#e04300] cursor-pointer"
                  >
                    Explore all sessions →
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 uppercase tracking-wider text-[11px]">
                        <th className="py-2.5 pr-4 font-semibold">Date</th>
                        <th className="py-2.5 pr-4 font-semibold">Activity</th>
                        <th className="py-2.5 pr-4 font-semibold">Sport</th>
                        <th className="py-2.5 pr-4 font-semibold text-right">Distance</th>
                        <th className="py-2.5 pr-4 font-semibold text-right">Time</th>
                        <th className="py-2.5 pr-4 font-semibold text-right">Pace / Speed</th>
                        <th className="py-2.5 pr-4 font-semibold text-right">Avg HR</th>
                        <th className="py-2.5 font-semibold text-right">Load</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {dashboard.recent_activities.slice(0, 8).map((act) => (
                        <tr key={act.id} className="hover:bg-slate-50/80">
                          <td className="py-3 pr-4 text-slate-500 tabular-nums whitespace-nowrap">
                            {formatDateShort(act.start_date_local)}
                          </td>
                          <td className="py-3 pr-4 font-medium text-slate-900">{act.name}</td>
                          <td className="py-3 pr-4">
                            <span
                              className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-medium border ${getSportBadgeClasses(
                                act.sport_type,
                              )}`}
                            >
                              {act.sport_type}
                            </span>
                          </td>
                          <td className="py-3 pr-4 text-right tabular-nums font-medium text-slate-800">
                            {(act.distance / 1000).toFixed(1)} km
                          </td>
                          <td className="py-3 pr-4 text-right tabular-nums text-slate-600">
                            {formatDuration(act.moving_time)}
                          </td>
                          <td className="py-3 pr-4 text-right tabular-nums font-mono text-slate-700">
                            {formatPaceFromSpeed(act.average_speed, act.sport_type)}
                          </td>
                          <td className="py-3 pr-4 text-right tabular-nums text-slate-600">
                            {act.average_heartrate ? `${Math.round(act.average_heartrate)} bpm` : '—'}
                          </td>
                          <td className="py-3 text-right tabular-nums font-mono font-semibold text-slate-900">
                            {act.computed_load}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {dashboard && activeTab !== 'overview' && (
            <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-slate-500 text-sm">
              <SlidersHorizontal className="w-6 h-6 mx-auto text-slate-400 mb-2" />
              This view is being built in the next surgical PR.
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
