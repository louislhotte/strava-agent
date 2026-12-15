import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Cpu, Footprints } from 'lucide-react';
import { fetchActivityDetail } from '../api/client';
import { ActivityMap } from '../components/activity/ActivityMap';
import { SplitsPanel } from '../components/activity/SplitsPanel';
import { StreamCharts } from '../components/activity/StreamCharts';
import { SignalList } from '../components/SignalList';
import { Card, CardHeader, ErrorBanner, SkeletonBlocks, StatTile } from '../components/ui';
import { ZoneBars } from '../components/ZoneBars';
import { useApi } from '../hooks/useApi';
import {
  decodePolyline,
  formatDateFull,
  formatDuration,
  formatPaceFromSpeed,
  getSportBadgeClasses,
  getSportColor,
  isRunSport,
  splitValueUnit,
} from '../utils/format';

interface ActivityDetailViewProps {
  activityId: number;
  refreshKey: number;
  onLoaded: () => void;
  onBack: () => void;
}

export function ActivityDetailView({ activityId, refreshKey, onLoaded, onBack }: ActivityDetailViewProps) {
  const { data: activity, error, isLoading } = useApi(
    () => fetchActivityDetail(activityId),
    [activityId, refreshKey],
  );
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  useEffect(() => {
    if (activity) onLoaded();
  }, [activity, onLoaded]);

  const route = useMemo<Array<[number, number]>>(() => {
    if (!activity) return [];
    const encoded = activity.polyline ?? activity.map.summary_polyline;
    if (encoded) {
      try {
        return decodePolyline(encoded);
      } catch (err) {
        console.error('Failed to decode activity polyline', err);
      }
    }
    return activity.streams.flatMap((p) => (p.latlng ? [p.latlng] : []));
  }, [activity]);

  const backButton = (
    <button
      type="button"
      onClick={onBack}
      className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
    >
      <ArrowLeft className="w-3.5 h-3.5" /> All activities
    </button>
  );

  if (error && !activity) {
    return (
      <>
        {backButton}
        <ErrorBanner message={error} />
      </>
    );
  }
  if (isLoading && !activity) return <SkeletonBlocks count={3} height="h-48" />;
  if (!activity) return null;

  const isRun = isRunSport(activity.sport_type);
  const highlight = hoverIndex !== null ? (activity.streams[hoverIndex]?.latlng ?? null) : null;
  const [speedValue, speedUnit] = splitValueUnit(
    formatPaceFromSpeed(activity.average_speed, activity.sport_type),
  );
  const avgCadence = activity.average_cadence ? Math.round(activity.average_cadence * (isRun ? 2 : 1)) : null;

  return (
    <>
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-2">
            {backButton}
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-xl font-semibold tracking-tight text-slate-900">{activity.name}</h2>
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-medium border ${getSportBadgeClasses(
                  activity.sport_type,
                )}`}
              >
                {activity.sport_type}
              </span>
            </div>
            <p className="text-xs text-slate-500">
              {formatDateFull(activity.start_date_local)} ·{' '}
              {activity.start_date_local.slice(11, 16)} local · Strava #{activity.id}
            </p>
            {activity.description && (
              <p className="text-sm text-slate-700 max-w-3xl">{activity.description}</p>
            )}
            <div className="flex flex-wrap gap-4 text-xs text-slate-500">
              {activity.gear_name && (
                <span className="inline-flex items-center gap-1.5">
                  <Footprints className="w-3.5 h-3.5" /> {activity.gear_name}
                </span>
              )}
              {activity.device_name && (
                <span className="inline-flex items-center gap-1.5">
                  <Cpu className="w-3.5 h-3.5" /> {activity.device_name}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-3">
          <StatTile label="Distance" value={(activity.distance / 1000).toFixed(2)} unit="km" />
          <StatTile label="Moving" value={formatDuration(activity.moving_time)} />
          <StatTile label={isRun ? 'Avg Pace' : 'Avg Speed'} value={speedValue} unit={speedUnit} />
          <StatTile label="Elevation" value={Math.round(activity.total_elevation_gain)} unit="m" />
          <StatTile
            label="Heart Rate"
            value={activity.average_heartrate ? Math.round(activity.average_heartrate) : '—'}
            unit="bpm"
            hint={activity.max_heartrate ? `max ${Math.round(activity.max_heartrate)}` : undefined}
          />
          <StatTile label="Load" value={activity.computed_load} unit="TRIMP" />
          <StatTile
            label="Decoupling"
            value={activity.aerobic_decoupling_pct !== null ? `${activity.aerobic_decoupling_pct}%` : '—'}
            hint="Pa:Hr drift"
          />
          {activity.average_watts ? (
            <StatTile label="Power" value={Math.round(activity.average_watts)} unit="W" />
          ) : (
            <StatTile
              label="Cadence"
              value={avgCadence ?? '—'}
              unit={avgCadence ? (isRun ? 'spm' : 'rpm') : undefined}
              hint={isRun && activity.efficiency_factor ? `EF ${activity.efficiency_factor.toFixed(2)}` : undefined}
            />
          )}
        </div>
      </Card>

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-6">
        <Card className="xl:col-span-2 flex flex-col">
          <CardHeader
            title="Route"
            subtitle="Full-resolution DetailedActivity polyline · hover the charts to trace the route"
          />
          <div className="flex-1 min-h-80">
            <ActivityMap coords={route} color={getSportColor(activity.sport_type)} highlight={highlight} />
          </div>
        </Card>
        <Card className="xl:col-span-3">
          <CardHeader
            title="Streams"
            subtitle={`GET /activities/${activity.id}/streams · ${activity.streams.length} downsampled points`}
          />
          {activity.streams.length > 0 ? (
            <StreamCharts
              streams={activity.streams}
              sportType={activity.sport_type}
              onHoverIndex={setHoverIndex}
            />
          ) : (
            <p className="text-sm text-slate-500">No streams recorded for this activity.</p>
          )}
        </Card>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-6">
        <Card className="xl:col-span-3">
          <CardHeader
            title="Kilometre Splits"
            subtitle="splits_metric · bar height = speed, colour = heart-rate zone"
          />
          {activity.splits_metric.length > 0 ? (
            <SplitsPanel
              splits={activity.splits_metric}
              zones={activity.zone_breakdown_sec}
              sportType={activity.sport_type}
            />
          ) : (
            <p className="text-sm text-slate-500">Strava reports no metric splits for this activity.</p>
          )}
        </Card>
        <div className="xl:col-span-2 space-y-6">
          <Card>
            <CardHeader title="Time in Heart-Rate Zones" subtitle="Time-weighted from the HR stream" />
            <ZoneBars zones={activity.zone_breakdown_sec} />
          </Card>
          <Card>
            <CardHeader title="Session Insights" subtitle="Deterministic rules · zero AI" />
            <SignalList signals={activity.activity_insights} />
          </Card>
        </div>
      </div>
    </>
  );
}
