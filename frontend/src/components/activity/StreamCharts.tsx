import { type ReactElement, useMemo } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { ActivityStreamPoint } from '../../types/api';
import { formatClockTime, formatPaceSecPerKm, isRunSport } from '../../utils/format';

interface StreamChartsProps {
  streams: ActivityStreamPoint[];
  sportType: string;
  onHoverIndex: (index: number | null) => void;
}

interface ChartState {
  activeTooltipIndex?: number | string | null;
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))];
}

/** Pace for runs (min/km, faster at the top), speed for everything else (km/h). */
function speedMetric(sportType: string) {
  if (isRunSport(sportType)) {
    return {
      label: 'Pace',
      unit: '/km',
      reversed: true,
      value: (p: ActivityStreamPoint) => p.pace_sec_per_km,
      format: (v: number) => formatPaceSecPerKm(v).replace(' /km', ''),
    };
  }
  return {
    label: 'Speed',
    unit: 'km/h',
    reversed: false,
    value: (p: ActivityStreamPoint) => Math.round(p.velocity_mps * 36) / 10,
    format: (v: number) => v.toFixed(1),
  };
}

export function StreamCharts({ streams, sportType, onHoverIndex }: StreamChartsProps) {
  const metric = useMemo(() => speedMetric(sportType), [sportType]);
  const data = useMemo(
    () =>
      streams.map((p) => ({
        km: p.distance_km,
        time: p.time_sec,
        speed: metric.value(p),
        hr: p.heartrate,
        alt: p.altitude_m,
      })),
    [streams, metric],
  );

  const speedDomain = useMemo(() => {
    const values = data.map((d) => d.speed).filter((v): v is number => v !== null && v > 0);
    const lo = percentile(values, 0.02);
    const hi = percentile(values, 0.98);
    const pad = (hi - lo) * 0.1 || 1;
    return [Math.max(0, Math.floor(lo - pad)), Math.ceil(hi + pad)];
  }, [data]);

  const hasHr = data.some((d) => d.hr !== null);
  const hasAltitude = data.some((d) => d.alt !== 0);

  const handleMove = (state: ChartState) => {
    const idx = state?.activeTooltipIndex;
    onHoverIndex(idx === undefined || idx === null ? null : Number(idx));
  };
  const common = {
    data,
    syncId: 'activity-streams',
    margin: { top: 4, right: 12, left: 0, bottom: 0 },
    onMouseMove: handleMove,
    onMouseLeave: () => onHoverIndex(null),
  };
  const xAxis = (show: boolean) => (
    <XAxis
      dataKey="km"
      type="number"
      domain={['dataMin', 'dataMax']}
      tickFormatter={(v: number) => `${v.toFixed(0)} km`}
      tick={{ fontSize: 10, fill: '#64748b' }}
      tickLine={false}
      axisLine={false}
      hide={!show}
    />
  );
  const tooltip = (
    <Tooltip
      cursor={{ stroke: '#0f172a', strokeWidth: 1, strokeDasharray: '3 3' }}
      contentStyle={{ fontSize: 12, borderRadius: 8, borderColor: '#e2e8f0' }}
      labelFormatter={(_, payload) => {
        const row = payload?.[0]?.payload as { km: number; time: number } | undefined;
        return row ? `${row.km.toFixed(2)} km · ${formatClockTime(row.time)}` : '';
      }}
      formatter={(value: number, name: string) => {
        if (name === 'speed') return [`${metric.format(value)} ${metric.unit}`, metric.label];
        if (name === 'hr') return [`${value} bpm`, 'Heart rate'];
        return [`${value} m`, 'Elevation'];
      }}
    />
  );

  return (
    <div className="space-y-1">
      <ChartRow title={`${metric.label} (${metric.unit})`} color="#fc4c02">
        <LineChart {...common}>
          <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
          {xAxis(false)}
          <YAxis
            dataKey="speed"
            domain={speedDomain}
            reversed={metric.reversed}
            allowDataOverflow
            tickFormatter={metric.format}
            tick={{ fontSize: 10, fill: '#64748b' }}
            tickLine={false}
            axisLine={false}
            width={44}
          />
          {tooltip}
          <Line dataKey="speed" stroke="#fc4c02" strokeWidth={1.75} dot={false} isAnimationActive={false} />
        </LineChart>
      </ChartRow>

      {hasHr && (
        <ChartRow title="Heart rate (bpm)" color="#e11d48">
          <LineChart {...common}>
            <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
            {xAxis(false)}
            <YAxis
              dataKey="hr"
              domain={['dataMin - 5', 'dataMax + 5']}
              tick={{ fontSize: 10, fill: '#64748b' }}
              tickLine={false}
              axisLine={false}
              width={44}
            />
            {tooltip}
            <Line dataKey="hr" stroke="#e11d48" strokeWidth={1.75} dot={false} isAnimationActive={false} />
          </LineChart>
        </ChartRow>
      )}

      {hasAltitude && (
        <ChartRow title="Elevation (m)" color="#64748b" showAxis>
          <AreaChart {...common}>
            <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
            {xAxis(true)}
            <YAxis
              dataKey="alt"
              domain={['dataMin - 5', 'dataMax + 5']}
              tickFormatter={(v: number) => v.toFixed(0)}
              tick={{ fontSize: 10, fill: '#64748b' }}
              tickLine={false}
              axisLine={false}
              width={44}
            />
            {tooltip}
            <Area
              dataKey="alt"
              stroke="#64748b"
              fill="#cbd5e1"
              fillOpacity={0.6}
              strokeWidth={1.25}
              isAnimationActive={false}
            />
          </AreaChart>
        </ChartRow>
      )}
    </div>
  );
}

function ChartRow({
  title,
  color,
  showAxis = false,
  children,
}: {
  title: string;
  color: string;
  showAxis?: boolean;
  children: ReactElement;
}) {
  const height = showAxis ? 128 : 108;
  return (
    <div>
      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
        <span className="w-2.5 h-0.5 rounded-full" style={{ backgroundColor: color }} />
        {title}
      </div>
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height={height} minWidth={280}>
          {children}
        </ResponsiveContainer>
      </div>
    </div>
  );
}
