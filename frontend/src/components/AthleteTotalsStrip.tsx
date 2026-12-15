import { useState } from 'react';
import { Bike, Footprints, Mountain, Waves } from 'lucide-react';
import type { StravaAthleteStats, StravaTotals } from '../types/api';

interface AthleteTotalsStripProps {
  stats: StravaAthleteStats;
}

type StatsHorizon = 'recent' | 'ytd' | 'all';

const HORIZON_LABELS: Record<StatsHorizon, string> = {
  recent: 'Last 4 Weeks',
  ytd: 'Year to Date',
  all: 'All Time',
};

function formatHours(seconds: number): string {
  const hours = seconds / 3600;
  if (hours >= 100) {
    return `${Math.round(hours)}h`;
  }
  return `${hours.toFixed(1)}h`;
}

export function AthleteTotalsStrip({ stats }: AthleteTotalsStripProps) {
  const [horizon, setHorizon] = useState<StatsHorizon>('ytd');

  const cards: Array<{
    key: string;
    label: string;
    totals: StravaTotals;
    icon: typeof Footprints;
    accent: string;
    badgeBg: string;
  }> = [
    {
      key: 'run',
      label: 'Running & Trail',
      totals:
        horizon === 'recent'
          ? stats.recent_run_totals
          : horizon === 'ytd'
            ? stats.ytd_run_totals
            : stats.all_run_totals,
      icon: Footprints,
      accent: 'text-[#fc4c02]',
      badgeBg: 'bg-orange-50',
    },
    {
      key: 'ride',
      label: 'Cycling',
      totals:
        horizon === 'recent'
          ? stats.recent_ride_totals
          : horizon === 'ytd'
            ? stats.ytd_ride_totals
            : stats.all_ride_totals,
      icon: Bike,
      accent: 'text-blue-600',
      badgeBg: 'bg-blue-50',
    },
    {
      key: 'swim',
      label: 'Swimming',
      totals:
        horizon === 'recent'
          ? stats.recent_swim_totals
          : horizon === 'ytd'
            ? stats.ytd_swim_totals
            : stats.all_swim_totals,
      icon: Waves,
      accent: 'text-cyan-600',
      badgeBg: 'bg-cyan-50',
    },
  ];

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Strava Athlete Totals
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Direct rollup from <code className="font-mono text-[11px] text-slate-600">/athletes/:id/stats</code> across Run, Ride, and Swim
          </p>
        </div>
        <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5">
          {(['recent', 'ytd', 'all'] as const).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setHorizon(key)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                horizon === key
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              {HORIZON_LABELS[key]}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {cards.map((card) => {
          const Icon = card.icon;
          const distKm = card.totals.distance / 1000;
          return (
            <div
              key={card.key}
              className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-4 flex flex-col justify-between"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span
                    className={`w-7 h-7 rounded-lg ${card.badgeBg} flex items-center justify-center`}
                  >
                    <Icon className={`w-4 h-4 ${card.accent}`} />
                  </span>
                  <span className="text-xs font-semibold text-slate-800">{card.label}</span>
                </div>
                <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                  {card.totals.count} sessions
                </span>
              </div>

              <div className="mt-3 flex items-baseline gap-2">
                <span className="text-2xl font-bold text-slate-900 tabular-nums">
                  {distKm >= 100 ? distKm.toFixed(0) : distKm.toFixed(1)}
                </span>
                <span className="text-xs font-medium text-slate-500">km</span>
                <span className="ml-auto text-xs font-medium text-slate-600 tabular-nums">
                  {formatHours(card.totals.moving_time)} moving
                </span>
              </div>

              <div className="mt-2 pt-2 border-t border-slate-200/70 flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
                <span className="inline-flex items-center gap-1">
                  <Mountain className="w-3 h-3 text-slate-400" />
                  {Math.round(card.totals.elevation_gain).toLocaleString()} m D+
                </span>
                <span>
                  {card.totals.count > 0
                    ? `${(distKm / card.totals.count).toFixed(1)} km / session`
                    : 'No sessions'}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
