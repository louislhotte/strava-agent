import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { ActivitySplit, ZoneTimeBreakdown } from '../../types/api';
import { formatDuration, formatPaceSecPerKm, isRunSport } from '../../utils/format';

interface SplitsPanelProps {
  splits: ActivitySplit[];
  zones: ZoneTimeBreakdown[];
  sportType: string;
}

function zoneColorForHr(hr: number | null, zones: ZoneTimeBreakdown[]): string {
  if (hr === null) return '#94a3b8';
  const zone = zones.find((z) => hr < z.max_hr) ?? zones[zones.length - 1];
  return zone?.color ?? '#94a3b8';
}

/** Per-kilometre splits: bar height = speed, colour = HR zone of that kilometre. */
export function SplitsPanel({ splits, zones, sportType }: SplitsPanelProps) {
  const isRun = isRunSport(sportType);
  const data = splits.map((s) => ({
    label: s.distance < 990 ? `${s.split}*` : String(s.split),
    speedKmh: Math.round(s.average_speed * 36) / 10,
    paceSec: s.average_speed > 0 ? Math.round(1000 / s.average_speed) : null,
    hr: s.average_heartrate,
    elev: s.elevation_difference,
    time: s.moving_time,
    distance: s.distance,
  }));
  const minSpeed = Math.min(...data.map((d) => d.speedKmh));
  const maxSpeed = Math.max(...data.map((d) => d.speedKmh));

  return (
    <div className="space-y-4">
      <div style={{ height: 180 }}>
        <ResponsiveContainer width="100%" height={180} minWidth={280}>
          <BarChart data={data} margin={{ top: 4, right: 8, left: 0, bottom: 0 }} barCategoryGap={2}>
            <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
            <XAxis
              dataKey="label"
              tick={{ fontSize: 10, fill: '#64748b' }}
              tickLine={false}
              axisLine={false}
              interval="preserveStartEnd"
            />
            <YAxis
              dataKey="speedKmh"
              domain={[Math.max(0, Math.floor(minSpeed * 0.9)), Math.ceil(maxSpeed * 1.03)]}
              tickFormatter={(v: number) =>
                isRun ? formatPaceSecPerKm(3600 / v).replace(' /km', '') : v.toFixed(0)
              }
              tick={{ fontSize: 10, fill: '#64748b' }}
              tickLine={false}
              axisLine={false}
              width={40}
            />
            <Tooltip
              cursor={{ fill: '#f1f5f9' }}
              contentStyle={{ fontSize: 12, borderRadius: 8, borderColor: '#e2e8f0' }}
              labelFormatter={(label: string) => `Km ${label.replace('*', ' (partial)')}`}
              formatter={(_value: number, _name: string, item: { payload?: (typeof data)[number] }) => {
                const row = item.payload;
                if (!row) return ['', ''];
                const pace = isRun ? formatPaceSecPerKm(row.paceSec) : `${row.speedKmh} km/h`;
                const hr = row.hr ? ` · ${Math.round(row.hr)} bpm` : '';
                return [`${pace}${hr} · ${row.elev >= 0 ? '+' : ''}${row.elev} m`, 'Split'];
              }}
            />
            <Bar dataKey="speedKmh" radius={[3, 3, 0, 0]} isAnimationActive={false}>
              {data.map((d) => (
                <Cell key={d.label} fill={zoneColorForHr(d.hr, zones)} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>

      <div className="max-h-64 overflow-y-auto rounded-lg border border-slate-200">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-slate-50 text-slate-500 text-[11px] uppercase tracking-wider">
            <tr>
              <th className="py-2 px-3 text-left font-semibold">Km</th>
              <th className="py-2 px-3 text-right font-semibold">{isRun ? 'Pace' : 'Speed'}</th>
              <th className="py-2 px-3 text-right font-semibold">Time</th>
              <th className="py-2 px-3 text-right font-semibold">Elev</th>
              <th className="py-2 px-3 text-right font-semibold">HR</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 tabular-nums">
            {data.map((d) => (
              <tr key={d.label}>
                <td className="py-1.5 px-3 font-medium text-slate-700">{d.label}</td>
                <td className="py-1.5 px-3 text-right font-mono text-slate-800">
                  {isRun ? formatPaceSecPerKm(d.paceSec) : `${d.speedKmh} km/h`}
                </td>
                <td className="py-1.5 px-3 text-right text-slate-600">{formatDuration(d.time)}</td>
                <td className="py-1.5 px-3 text-right text-slate-600">
                  {d.elev >= 0 ? '+' : ''}
                  {d.elev.toFixed(0)} m
                </td>
                <td className="py-1.5 px-3 text-right">
                  <span className="inline-flex items-center gap-1.5 text-slate-700">
                    <span
                      className="w-2 h-2 rounded-full"
                      style={{ backgroundColor: zoneColorForHr(d.hr, zones) }}
                    />
                    {d.hr ? Math.round(d.hr) : '—'}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
