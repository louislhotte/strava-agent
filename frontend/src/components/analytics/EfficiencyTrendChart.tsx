import {
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Scatter,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { EfficiencyPoint } from '../../types/api';
import { formatPaceSecPerKm } from '../../utils/format';

interface EfficiencyTrendChartProps {
  points: EfficiencyPoint[];
  onOpenActivity: (activityId: number) => void;
}

/** Per-run Efficiency Factor (dots) with its 5-session rolling mean (line). */
export function EfficiencyTrendChart({ points, onOpenActivity }: EfficiencyTrendChartProps) {
  if (points.length === 0) {
    return (
      <p className="py-10 text-center text-sm text-slate-500">
        Not enough steady runs (≥ 25 min with heart rate) in this window.
      </p>
    );
  }
  const data = points.map((p, i) => ({ ...p, idx: i, label: p.date.slice(5) }));
  const values = points.map((p) => p.efficiency_factor);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const pad = (hi - lo) * 0.15 || 0.05;

  return (
    <div style={{ height: 260 }}>
      <ResponsiveContainer width="100%" height={260} minWidth={300}>
        <ComposedChart
          data={data}
          margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
          onClick={(state: { activePayload?: Array<{ payload: EfficiencyPoint }> }) => {
            const id = state?.activePayload?.[0]?.payload.activity_id;
            if (id) onOpenActivity(id);
          }}
        >
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
          <XAxis
            dataKey="label"
            tick={{ fontSize: 10, fill: '#64748b' }}
            tickLine={false}
            axisLine={false}
            minTickGap={24}
          />
          <YAxis
            domain={[Math.max(0, lo - pad), hi + pad]}
            tickFormatter={(v: number) => v.toFixed(2)}
            tick={{ fontSize: 10, fill: '#64748b' }}
            tickLine={false}
            axisLine={false}
            width={40}
          />
          <Tooltip
            cursor={{ stroke: '#94a3b8', strokeDasharray: '3 3' }}
            contentStyle={{ fontSize: 12, borderRadius: 8, borderColor: '#e2e8f0' }}
            labelFormatter={(_, payload) => {
              const row = payload?.[0]?.payload as EfficiencyPoint | undefined;
              return row ? `${row.date} · ${row.activity_name}` : '';
            }}
            formatter={(value: number, name: string, item: { payload?: EfficiencyPoint }) => {
              if (name === 'rolling_ef') return [value.toFixed(3), '5-run rolling EF'];
              const row = item.payload;
              const detail = row
                ? ` (${formatPaceSecPerKm(row.avg_pace_sec_km)} @ ${row.avg_hr} bpm, ${row.distance_km} km)`
                : '';
              return [`${value.toFixed(3)}${detail}`, 'Session EF'];
            }}
          />
          <Scatter
            dataKey="efficiency_factor"
            fill="#fc4c02"
            fillOpacity={0.45}
            isAnimationActive={false}
            cursor="pointer"
          />
          <Line
            dataKey="rolling_ef"
            stroke="#1d4ed8"
            strokeWidth={2.25}
            dot={false}
            type="monotone"
            isAnimationActive={false}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
