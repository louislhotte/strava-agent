import { Activity, Flame, Gauge, HeartPulse, TrendingUp } from 'lucide-react';
import type { DashboardSummaryKpis } from '../types/api';

interface KpiStripProps {
  kpis: DashboardSummaryKpis;
}

const FORM_BADGE: Record<
  DashboardSummaryKpis['form_status'],
  { label: string; classes: string }
> = {
  fresh: { label: 'Fresh', classes: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  optimal: { label: 'Optimal', classes: 'bg-blue-50 text-blue-700 border-blue-200' },
  productive_fatigue: {
    label: 'Productive Build',
    classes: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  overreaching: { label: 'Overreaching', classes: 'bg-rose-50 text-rose-700 border-rose-200' },
};

export function KpiStrip({ kpis }: KpiStripProps) {
  const formBadge = FORM_BADGE[kpis.form_status];
  const deltaPositive = (kpis.weekly_distance_delta_pct ?? 0) >= 0;

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3.5">
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
        <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
          <span>7-Day Distance</span>
          <Activity className="w-4 h-4 text-[#fc4c02]" />
        </div>
        <div className="mt-2.5 flex items-baseline gap-2">
          <span className="text-2xl font-bold tabular-nums text-slate-900">
            {kpis.weekly_distance_km.toFixed(1)}
          </span>
          <span className="text-xs font-medium text-slate-500">km</span>
          {kpis.weekly_distance_delta_pct !== null && (
            <span
              className={`ml-auto text-[11px] font-semibold px-1.5 py-0.5 rounded-md tabular-nums ${
                deltaPositive
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              {deltaPositive ? '+' : ''}
              {kpis.weekly_distance_delta_pct}%
            </span>
          )}
        </div>
        <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
          {kpis.weekly_activities} sessions · {kpis.weekly_time_hours}h · {kpis.weekly_elevation_m}m D+
        </p>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
        <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
          <span>Fitness (CTL)</span>
          <TrendingUp className="w-4 h-4 text-blue-600" />
        </div>
        <div className="mt-2.5 flex items-baseline gap-2">
          <span className="text-2xl font-bold tabular-nums text-slate-900">
            {kpis.current_ctl.toFixed(1)}
          </span>
          <span className="text-xs font-medium text-slate-500">42d EWMA</span>
        </div>
        <p className="mt-1.5 text-xs text-slate-500">Chronic aerobic training base</p>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
        <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
          <span>Fatigue (ATL)</span>
          <Flame className="w-4 h-4 text-amber-500" />
        </div>
        <div className="mt-2.5 flex items-baseline gap-2">
          <span className="text-2xl font-bold tabular-nums text-slate-900">
            {kpis.current_atl.toFixed(1)}
          </span>
          <span className="text-xs font-medium text-slate-500">7d EWMA</span>
        </div>
        <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
          ACWR ratio: <strong className="text-slate-700">{kpis.current_acwr.toFixed(2)}</strong>
        </p>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
        <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
          <span>Form (TSB)</span>
          <Gauge className="w-4 h-4 text-emerald-600" />
        </div>
        <div className="mt-2.5 flex items-center gap-2">
          <span
            className={`text-2xl font-bold tabular-nums ${
              kpis.current_tsb >= 0 ? 'text-emerald-700' : 'text-slate-900'
            }`}
          >
            {kpis.current_tsb >= 0 ? `+${kpis.current_tsb.toFixed(1)}` : kpis.current_tsb.toFixed(1)}
          </span>
          <span
            className={`ml-auto text-[11px] font-medium px-2 py-0.5 rounded-full border ${formBadge.classes}`}
          >
            {formBadge.label}
          </span>
        </div>
        <p className="mt-1.5 text-xs text-slate-500">CTL minus ATL readiness index</p>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
        <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
          <span>80/20 Base & Streak</span>
          <HeartPulse className="w-4 h-4 text-rose-500" />
        </div>
        <div className="mt-2.5 flex items-baseline gap-2">
          <span className="text-2xl font-bold tabular-nums text-slate-900">
            {kpis.polarized_easy_pct}%
          </span>
          <span className="text-xs font-medium text-slate-500">Z1–Z2</span>
        </div>
        <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
          {kpis.current_streak_weeks}-week active streak (≥2/wk)
        </p>
      </div>
    </div>
  );
}
