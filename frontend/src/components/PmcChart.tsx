import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { DailyLoadPoint } from '../types/api';

interface PmcChartProps {
  data: DailyLoadPoint[];
}

export function PmcChart({ data }: PmcChartProps) {
  const formatted = data.map((d) => ({
    ...d,
    shortDate: d.date.slice(5),
  }));

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Performance Management Chart (CTL / ATL / TSB)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Banister Impulse-Response model — daily TRIMP load bars with 42d Fitness, 7d Fatigue, and
            Form balance
          </p>
        </div>
        <div className="flex items-center gap-4 text-xs text-slate-600">
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-slate-300" /> Daily Load
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-blue-600 rounded-full" /> Fitness (CTL)
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-[#fc4c02] rounded-full" /> Fatigue (ATL)
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-emerald-500 rounded-full" /> Form (TSB)
          </span>
        </div>
      </div>

      <div className="w-full" style={{ height: 288 }}>
        <ResponsiveContainer width="100%" height={288} minWidth={300}>
          <ComposedChart data={formatted} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
            <XAxis
              dataKey="shortDate"
              tick={{ fontSize: 11, fill: '#64748b' }}
              tickLine={false}
              axisLine={{ stroke: '#cbd5e1' }}
              minTickGap={24}
            />
            <YAxis
              yAxisId="load"
              tick={{ fontSize: 11, fill: '#64748b' }}
              tickLine={false}
              axisLine={false}
            />
            <YAxis
              yAxisId="tsb"
              orientation="right"
              tick={{ fontSize: 11, fill: '#64748b' }}
              tickLine={false}
              axisLine={false}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: '#0f172a',
                border: 'none',
                borderRadius: '10px',
                color: '#f8fafc',
                fontSize: '12px',
              }}
              labelStyle={{ color: '#94a3b8', marginBottom: 4 }}
            />
            <ReferenceLine yAxisId="tsb" y={0} stroke="#94a3b8" strokeDasharray="4 4" />
            <Bar
              yAxisId="load"
              dataKey="load"
              name="Daily Load"
              fill="#cbd5e1"
              radius={[2, 2, 0, 0]}
              barSize={6}
              isAnimationActive={false}
            />
            <Area
              yAxisId="tsb"
              type="monotone"
              dataKey="tsb"
              name="Form (TSB)"
              stroke="#10b981"
              fill="#10b981"
              fillOpacity={0.12}
              strokeWidth={1.75}
              dot={false}
              isAnimationActive={false}
            />
            <Line
              yAxisId="load"
              type="monotone"
              dataKey="ctl"
              name="Fitness (CTL)"
              stroke="#2563eb"
              strokeWidth={2.25}
              dot={false}
              isAnimationActive={false}
            />
            <Line
              yAxisId="load"
              type="monotone"
              dataKey="atl"
              name="Fatigue (ATL)"
              stroke="#fc4c02"
              strokeWidth={2}
              dot={false}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
