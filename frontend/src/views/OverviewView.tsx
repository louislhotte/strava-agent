import { useEffect } from 'react';
import { fetchDashboard } from '../api/client';
import { AthleteTotalsStrip } from '../components/AthleteTotalsStrip';
import { FeedbackPanel } from '../components/FeedbackPanel';
import { KpiStrip } from '../components/KpiStrip';
import { PmcChart } from '../components/PmcChart';
import { Card, CardHeader, ErrorBanner, SkeletonBlocks } from '../components/ui';
import { VolumeAndZonesCharts } from '../components/VolumeAndZonesCharts';
import { useApi } from '../hooks/useApi';
import {
  formatDateShort,
  formatDuration,
  formatPaceFromSpeed,
  getSportBadgeClasses,
} from '../utils/format';

interface OverviewViewProps {
  windowDays: number;
  refreshKey: number;
  onLoaded: () => void;
  onOpenActivity: (activityId: number) => void;
  onBrowseActivities: () => void;
}

export function OverviewView({
  windowDays,
  refreshKey,
  onLoaded,
  onOpenActivity,
  onBrowseActivities,
}: OverviewViewProps) {
  const { data: dashboard, error, isLoading } = useApi(
    () => fetchDashboard(windowDays),
    [windowDays, refreshKey],
  );

  useEffect(() => {
    if (dashboard) onLoaded();
  }, [dashboard, onLoaded]);

  if (error && !dashboard) return <ErrorBanner message={error} />;
  if (isLoading && !dashboard) return <SkeletonBlocks count={6} />;
  if (!dashboard) return null;

  return (
    <>
      {error && <ErrorBanner message={error} />}
      <KpiStrip kpis={dashboard.kpis} />
      <PmcChart data={dashboard.pmc_series} />
      <VolumeAndZonesCharts
        weeklyVolume={dashboard.weekly_volume}
        zones={dashboard.zone_distribution}
        kpis={dashboard.kpis}
      />
      <FeedbackPanel feedback={dashboard.feedback} kpis={dashboard.kpis} />
      <AthleteTotalsStrip stats={dashboard.stats} />

      <Card>
        <CardHeader
          title="Recent Sessions"
          subtitle="Latest recorded workouts contributing to current fitness & fatigue"
          actions={
            <button
              type="button"
              onClick={onBrowseActivities}
              className="text-xs font-medium text-[#fc4c02] hover:text-[#e04300] cursor-pointer"
            >
              Explore all sessions →
            </button>
          }
        />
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
                <tr
                  key={act.id}
                  onClick={() => onOpenActivity(act.id)}
                  className="hover:bg-slate-50/80 cursor-pointer"
                >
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
      </Card>
    </>
  );
}
