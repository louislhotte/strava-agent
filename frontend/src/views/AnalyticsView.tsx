import { useEffect } from 'react';
import { Medal, TrendingDown, TrendingUp } from 'lucide-react';
import { fetchAnalytics } from '../api/client';
import { ConsistencyHeatmap } from '../components/analytics/ConsistencyHeatmap';
import { EfficiencyTrendChart } from '../components/analytics/EfficiencyTrendChart';
import { Card, CardHeader, ErrorBanner, SkeletonBlocks, StatTile } from '../components/ui';
import { ZoneBars } from '../components/ZoneBars';
import { useApi } from '../hooks/useApi';
import {
  formatClockTime,
  formatDateShort,
  formatPaceSecPerKm,
  getSportColor,
} from '../utils/format';

interface AnalyticsViewProps {
  windowDays: number;
  refreshKey: number;
  onLoaded: () => void;
  onOpenActivity: (activityId: number) => void;
}

export function AnalyticsView({ windowDays, refreshKey, onLoaded, onOpenActivity }: AnalyticsViewProps) {
  const { data, error, isLoading } = useApi(() => fetchAnalytics(windowDays), [windowDays, refreshKey]);

  useEffect(() => {
    if (data) onLoaded();
  }, [data, onLoaded]);

  if (error && !data) return <ErrorBanner message={error} />;
  if (isLoading && !data) return <SkeletonBlocks count={6} />;
  if (!data) return null;

  const activeDays = data.heatmap.filter((d) => d.count > 0).length;
  const sessions = data.heatmap.reduce((s, d) => s + d.count, 0);
  const delta = data.efficiency_delta_pct;
  const totalHours = data.sport_breakdown.reduce((s, b) => s + b.moving_time_hours, 0);

  return (
    <>
      {error && <ErrorBanner message={error} />}

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <StatTile
          label="Active Days"
          value={activeDays}
          unit={`/ ${data.heatmap.length}`}
          hint={`${Math.round((activeDays / Math.max(1, data.heatmap.length)) * 100)}% of days`}
        />
        <StatTile label="Sessions" value={sessions} hint={`${(sessions / (data.heatmap.length / 7)).toFixed(1)} per week`} />
        <StatTile label="Longest Streak" value={data.longest_streak_days} unit="days" hint="consecutive active days" />
        <StatTile label="Last 90 Days" value={data.active_days_last_90d} unit="active days" />
        <StatTile
          label="EF Trend"
          value={delta === null ? '—' : `${delta > 0 ? '+' : ''}${delta}%`}
          hint="2nd half vs 1st half of runs"
        />
      </div>

      <Card>
        <CardHeader
          title="Training Consistency Calendar"
          subtitle={`One cell per day over the last ${data.heatmap.length} days · hover for sessions, distance, and load`}
        />
        <ConsistencyHeatmap days={data.heatmap} />
      </Card>

      <Card>
        <CardHeader
          title="Aerobic Efficiency Factor (EF) Trend"
          subtitle="EF = speed (m/min) ÷ average HR on steady road runs ≥ 25 min · higher = more speed per heartbeat · click a dot to open the run"
          actions={
            delta !== null && (
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold ${
                  delta >= 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'
                }`}
              >
                {delta >= 0 ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
                {delta > 0 ? '+' : ''}
                {delta}% EF
              </span>
            )
          }
        />
        <EfficiencyTrendChart points={data.efficiency_trend} onOpenActivity={onOpenActivity} />
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2">
          <CardHeader
            title="Best Efforts"
            subtitle="Fastest whole-activity average pace among sessions at least as long as each distance (conservative estimate)"
          />
          {data.best_efforts.length === 0 ? (
            <p className="text-sm text-slate-500">No qualifying sessions in this window.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {data.best_efforts.map((effort) => (
                <button
                  key={effort.label}
                  type="button"
                  onClick={() => onOpenActivity(effort.activity_id)}
                  className="text-left rounded-lg border border-slate-200 p-3.5 hover:border-[#fc4c02]/40 hover:bg-orange-50/30 cursor-pointer transition-colors"
                >
                  <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    <span>{effort.label}</span>
                    <Medal className="w-4 h-4" style={{ color: getSportColor(effort.sport_type) }} />
                  </div>
                  <div className="mt-1.5 flex items-baseline gap-2">
                    <span className="text-xl font-bold tabular-nums text-slate-900">
                      {formatClockTime(effort.time_sec)}
                    </span>
                    <span className="text-xs font-mono text-slate-600">
                      {effort.sport_type === 'Ride'
                        ? `${((effort.distance_m / effort.time_sec) * 3.6).toFixed(1)} km/h`
                        : formatPaceSecPerKm(effort.pace_sec_per_km)}
                    </span>
                  </div>
                  <div className="mt-1 text-xs text-slate-500 truncate">
                    {formatDateShort(effort.date)} · {effort.activity_name}
                  </div>
                </button>
              ))}
            </div>
          )}
        </Card>

        <Card>
          <CardHeader title="Sport Mix" subtitle="Share of moving time" />
          <div className="space-y-3">
            <div className="flex h-3 w-full rounded-full overflow-hidden" aria-hidden="true">
              {data.sport_breakdown.map((s) => (
                <div
                  key={s.sport_type}
                  style={{ width: `${s.share_pct}%`, backgroundColor: getSportColor(s.sport_type) }}
                />
              ))}
            </div>
            <ul className="space-y-2.5 text-xs">
              {data.sport_breakdown.map((s) => (
                <li key={s.sport_type} className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-2 font-medium text-slate-800">
                    <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: getSportColor(s.sport_type) }} />
                    {s.sport_type}
                  </span>
                  <span className="text-slate-500 tabular-nums">
                    {s.count} × · {s.distance_km.toFixed(0)} km · {s.moving_time_hours} h
                  </span>
                  <span className="font-semibold tabular-nums text-slate-900 w-12 text-right">
                    {s.share_pct}%
                  </span>
                </li>
              ))}
            </ul>
            <p className="text-[11px] text-slate-500 tabular-nums">{totalHours.toFixed(1)} h total moving time</p>
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Heart-Rate Zone Distribution"
          subtitle="Estimated from session averages (68% primary zone, 22% below, 10% above) · no extra stream requests"
        />
        <ZoneBars zones={data.zone_distribution} />
      </Card>
    </>
  );
}
