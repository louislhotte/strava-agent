import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Search } from 'lucide-react';
import { fetchActivities } from '../api/client';
import { RouteThumbnail } from '../components/RouteThumbnail';
import { Card, CardHeader, ErrorBanner, SkeletonBlocks, StatTile } from '../components/ui';
import { useApi } from '../hooks/useApi';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import type { ActivitiesListResponse } from '../types/api';
import {
  formatDateFull,
  formatDuration,
  formatPaceFromSpeed,
  getSportBadgeClasses,
  isRunSport,
} from '../utils/format';

type ActivityRow = ActivitiesListResponse['activities'][number];
type SortKey = 'date' | 'distance' | 'time' | 'load' | 'ef';

const SORT_ACCESSORS: Record<SortKey, (a: ActivityRow) => number | string> = {
  date: (a) => a.start_date,
  distance: (a) => a.distance,
  time: (a) => a.moving_time,
  load: (a) => a.computed_load,
  ef: (a) => (isRunSport(a.sport_type) ? (a.efficiency_factor ?? -1) : -1),
};

interface ActivitiesViewProps {
  windowDays: number;
  refreshKey: number;
  onLoaded: () => void;
  onOpenActivity: (activityId: number) => void;
}

export function ActivitiesView({ windowDays, refreshKey, onLoaded, onOpenActivity }: ActivitiesViewProps) {
  const [sport, setSport] = useState('All');
  const [searchInput, setSearchInput] = useState('');
  const search = useDebouncedValue(searchInput.trim());
  const [sortKey, setSortKey] = useState<SortKey>('date');
  const [sortDesc, setSortDesc] = useState(true);

  const { data, error, isLoading } = useApi(
    () => fetchActivities({ days: windowDays, sport, search }),
    [windowDays, sport, search, refreshKey],
  );

  useEffect(() => {
    if (data) onLoaded();
  }, [data, onLoaded]);

  const rows = useMemo(() => {
    if (!data) return [];
    const accessor = SORT_ACCESSORS[sortKey];
    return [...data.activities].sort((a, b) => {
      const va = accessor(a);
      const vb = accessor(b);
      const cmp = va < vb ? -1 : va > vb ? 1 : 0;
      return sortDesc ? -cmp : cmp;
    });
  }, [data, sortKey, sortDesc]);

  const totals = useMemo(() => {
    const distanceKm = rows.reduce((s, a) => s + a.distance, 0) / 1000;
    const hours = rows.reduce((s, a) => s + a.moving_time, 0) / 3600;
    const elevation = rows.reduce((s, a) => s + a.total_elevation_gain, 0);
    const load = rows.reduce((s, a) => s + a.computed_load, 0);
    return { distanceKm, hours, elevation, avgLoad: rows.length ? load / rows.length : 0 };
  }, [rows]);

  function toggleSort(key: SortKey): void {
    if (key === sortKey) {
      setSortDesc((d) => !d);
    } else {
      setSortKey(key);
      setSortDesc(true);
    }
  }

  const sortHeader = (label: string, k: SortKey, align: 'left' | 'right' = 'right') => {
    const active = sortKey === k;
    const Arrow = sortDesc ? ArrowDown : ArrowUp;
    return (
      <th
        className={`py-2.5 pr-4 font-semibold ${align === 'right' ? 'text-right' : ''}`}
        aria-sort={active ? (sortDesc ? 'descending' : 'ascending') : 'none'}
      >
        <button
          type="button"
          onClick={() => toggleSort(k)}
          className={`inline-flex items-center gap-1 uppercase tracking-wider cursor-pointer ${
            active ? 'text-slate-900' : 'hover:text-slate-700'
          }`}
        >
          {label}
          {active && <Arrow className="w-3 h-3" />}
        </button>
      </th>
    );
  };

  const sports = ['All', ...(data?.available_sports ?? [])];

  return (
    <>
      <Card className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <label className="relative flex-1 min-w-56">
            <span className="sr-only">Search activities</span>
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search by name — e.g. threshold, long, Chevreuse"
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-sm focus:outline-none focus:ring-2 focus:ring-[#fc4c02]/30 focus:border-[#fc4c02]/50"
            />
          </label>
          <div role="group" aria-label="Sport filter" className="flex flex-wrap gap-1.5">
            {sports.map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={sport === s}
                onClick={() => setSport(s)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium border cursor-pointer transition-colors ${
                  sport === s
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                }`}
              >
                {s}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <StatTile label="Sessions" value={rows.length} hint={`last ${windowDays} days`} />
          <StatTile label="Distance" value={totals.distanceKm.toFixed(0)} unit="km" />
          <StatTile label="Moving Time" value={totals.hours.toFixed(1)} unit="h" />
          <StatTile label="Elevation" value={Math.round(totals.elevation).toLocaleString()} unit="m D+" />
          <StatTile label="Avg Load" value={totals.avgLoad.toFixed(0)} unit="pts" hint="TRIMP-normalized" />
        </div>
      </Card>

      {error && <ErrorBanner message={error} />}
      {isLoading && !data && <SkeletonBlocks count={3} />}

      {data && (
        <Card>
          <CardHeader
            title={`${rows.length} activities`}
            subtitle="Fetched from GET /athlete/activities · click a row for map, splits, and streams"
          />
          {rows.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500">
              No activities match these filters.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 text-[11px]">
                    {sortHeader('Date', 'date', 'left')}
                    <th className="py-2.5 pr-4 font-semibold uppercase tracking-wider">Activity</th>
                    {sortHeader('Distance', 'distance')}
                    {sortHeader('Time', 'time')}
                    <th className="py-2.5 pr-4 font-semibold uppercase tracking-wider text-right">
                      Pace / Speed
                    </th>
                    <th className="py-2.5 pr-4 font-semibold uppercase tracking-wider text-right">
                      Elev
                    </th>
                    <th className="py-2.5 pr-4 font-semibold uppercase tracking-wider text-right">
                      Avg HR
                    </th>
                    {sortHeader('EF', 'ef')}
                    {sortHeader('Load', 'load')}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((act) => (
                    <tr
                      key={act.id}
                      tabIndex={0}
                      onClick={() => onOpenActivity(act.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') onOpenActivity(act.id);
                      }}
                      className="hover:bg-slate-50/80 cursor-pointer focus:outline-none focus:bg-orange-50/60"
                    >
                      <td className="py-2.5 pr-4 text-slate-500 tabular-nums whitespace-nowrap">
                        {formatDateFull(act.start_date_local)}
                      </td>
                      <td className="py-2.5 pr-4">
                        <div className="flex items-center gap-3">
                          <RouteThumbnail polyline={act.map.summary_polyline} sportType={act.sport_type} />
                          <div className="min-w-0">
                            <div className="font-medium text-slate-900 truncate max-w-72">{act.name}</div>
                            <span
                              className={`mt-1 inline-block px-1.5 py-px rounded-full text-[10px] font-medium border ${getSportBadgeClasses(
                                act.sport_type,
                              )}`}
                            >
                              {act.sport_type}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 pr-4 text-right tabular-nums font-medium text-slate-800">
                        {(act.distance / 1000).toFixed(1)} km
                      </td>
                      <td className="py-2.5 pr-4 text-right tabular-nums text-slate-600">
                        {formatDuration(act.moving_time)}
                      </td>
                      <td className="py-2.5 pr-4 text-right tabular-nums font-mono text-slate-700">
                        {formatPaceFromSpeed(act.average_speed, act.sport_type)}
                      </td>
                      <td className="py-2.5 pr-4 text-right tabular-nums text-slate-600">
                        {Math.round(act.total_elevation_gain)} m
                      </td>
                      <td className="py-2.5 pr-4 text-right tabular-nums text-slate-600">
                        {act.average_heartrate ? `${Math.round(act.average_heartrate)}` : '—'}
                      </td>
                      <td className="py-2.5 pr-4 text-right tabular-nums font-mono text-slate-600">
                        {isRunSport(act.sport_type) ? (act.efficiency_factor?.toFixed(2) ?? '—') : '—'}
                      </td>
                      <td className="py-2.5 text-right tabular-nums font-mono font-semibold text-slate-900">
                        {act.computed_load}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
    </>
  );
}
