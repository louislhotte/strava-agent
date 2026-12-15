import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { DashboardSummaryKpis, WeeklyVolumePoint, ZoneTimeBreakdown } from '../types/api';
import { getSportColor } from '../utils/format';

interface VolumeAndZonesChartsProps {
  weeklyVolume: WeeklyVolumePoint[];
  zones: ZoneTimeBreakdown[];
  kpis: DashboardSummaryKpis;
}

export function VolumeAndZonesCharts({
  weeklyVolume,
  zones,
  kpis,
}: VolumeAndZonesChartsProps) {
  const sportKeys = Array.from(
    new Set(weeklyVolume.flatMap((w) => Object.keys(w.by_sport_km))),
  );

  const chartData = weeklyVolume.map((w) => ({
    week_label: w.week_label,
    total_distance_km: w.total_distance_km,
    ...w.by_sport_km,
  }));

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Weekly Distance by Sport</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Kilometers logged per calendar week across all active sports
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs text-slate-600">
            {sportKeys.map((sport) => (
              <span key={sport} className="flex items-center gap-1.5">
                <span
                  className="w-2.5 h-2.5 rounded-xs"
                  style={{ backgroundColor: getSportColor(sport) }}
                />
                {sport}
              </span>
            ))}
          </div>
        </div>

        <div className="w-full" style={{ height: 264 }}>
          <ResponsiveContainer width="100%" height={264} minWidth={280}>
            <BarChart data={chartData} margin={{ top: 8, right: 10, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis
                dataKey="week_label"
                tick={{ fontSize: 11, fill: '#64748b' }}
                tickLine={false}
                axisLine={{ stroke: '#cbd5e1' }}
              />
              <YAxis
                tick={{ fontSize: 11, fill: '#64748b' }}
                tickLine={false}
                axisLine={false}
                tickFormatter={(value: number) => `${value} km`}
                width={58}
              />
              <Tooltip
                formatter={(value: number, name: string) => [`${Number(value).toFixed(1)} km`, name]}
                contentStyle={{
                  backgroundColor: '#0f172a',
                  border: 'none',
                  borderRadius: '10px',
                  color: '#f8fafc',
                  fontSize: '12px',
                }}
              />
              {sportKeys.map((sport) => (
                <Bar
                  key={sport}
                  dataKey={sport}
                  stackId="km"
                  fill={getSportColor(sport)}
                  radius={[2, 2, 0, 0]}
                  isAnimationActive={false}
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-5 shadow-xs flex flex-col justify-between">
        <div>
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Heart Rate Zones & 80/20 Split
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Time-in-zone distribution across recorded HR sessions
              </p>
            </div>
          </div>

          {/* Polarized 3-zone summary bar */}
          <div className="mt-2 mb-5">
            <div className="flex items-center justify-between text-[11px] font-medium text-slate-600 mb-1.5 tabular-nums">
              <span>Easy Z1–Z2: {kpis.polarized_easy_pct}%</span>
              <span>Grey Z3: {kpis.polarized_moderate_pct}%</span>
              <span>Hard Z4–Z5: {kpis.polarized_hard_pct}%</span>
            </div>
            <div className="h-3 w-full rounded-full overflow-hidden flex bg-slate-100">
              <div
                style={{ width: `${kpis.polarized_easy_pct}%` }}
                className="bg-blue-500 h-full"
                title={`Easy Z1-Z2: ${kpis.polarized_easy_pct}%`}
              />
              <div
                style={{ width: `${kpis.polarized_moderate_pct}%` }}
                className="bg-emerald-500 h-full"
                title={`Moderate Z3: ${kpis.polarized_moderate_pct}%`}
              />
              <div
                style={{ width: `${kpis.polarized_hard_pct}%` }}
                className="bg-[#fc4c02] h-full"
                title={`Hard Z4-Z5: ${kpis.polarized_hard_pct}%`}
              />
            </div>
          </div>

          <div className="space-y-3">
            {zones.map((z) => {
              const hours = (z.seconds / 3600).toFixed(1);
              return (
                <div key={z.zone} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: z.color }}
                      />
                      <span className="font-semibold text-slate-800">{z.zone}</span>
                      <span className="text-slate-500">{z.label}</span>
                      <span className="text-[11px] font-mono text-slate-400">
                        {z.min_hr}–{z.max_hr} bpm
                      </span>
                    </div>
                    <div className="tabular-nums font-medium text-slate-700">
                      {z.percentage}%{' '}
                      <span className="text-slate-400 font-normal">({hours}h)</span>
                    </div>
                  </div>
                  <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${Math.min(100, z.percentage)}%`,
                        backgroundColor: z.color,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
