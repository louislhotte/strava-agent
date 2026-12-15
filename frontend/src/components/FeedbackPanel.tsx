import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Info,
  ShieldAlert,
} from 'lucide-react';
import type { DashboardSummaryKpis, FeedbackSignal } from '../types/api';

interface FeedbackPanelProps {
  feedback: FeedbackSignal[];
  kpis: DashboardSummaryKpis;
}

const SEVERITY_STYLES: Record<
  FeedbackSignal['severity'],
  { border: string; badge: string; icon: typeof CheckCircle2; iconColor: string }
> = {
  positive: {
    border: 'border-emerald-200 bg-emerald-50/40',
    badge: 'bg-emerald-100 text-emerald-800',
    icon: CheckCircle2,
    iconColor: 'text-emerald-600',
  },
  info: {
    border: 'border-blue-200 bg-blue-50/40',
    badge: 'bg-blue-100 text-blue-800',
    icon: Info,
    iconColor: 'text-blue-600',
  },
  caution: {
    border: 'border-amber-200 bg-amber-50/50',
    badge: 'bg-amber-100 text-amber-800',
    icon: AlertTriangle,
    iconColor: 'text-amber-600',
  },
  warning: {
    border: 'border-rose-200 bg-rose-50/50',
    badge: 'bg-rose-100 text-rose-800',
    icon: ShieldAlert,
    iconColor: 'text-rose-600',
  },
};

export function FeedbackPanel({ feedback, kpis }: FeedbackPanelProps) {
  const [expandedId, setExpandedId] = useState<string | null>(feedback[0]?.id ?? null);

  // Clamp ACWR to 0..2.0 scale for visual gauge pin
  const acwrClamped = Math.max(0, Math.min(2.0, kpis.current_acwr));
  const pinPercent = (acwrClamped / 2.0) * 100;

  return (
    <div className="space-y-5">
      {/* ACWR Load Guardrail Gauge */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Acute:Chronic Workload Ratio (ACWR) Injury Guardrail
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Deterministic Gabbett load-ratio band comparing 7-day fatigue against 42-day fitness
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-500">Current ACWR:</span>
            <span className="px-2.5 py-1 rounded-lg bg-slate-900 text-white font-mono text-sm font-semibold tabular-nums">
              {kpis.current_acwr.toFixed(2)}
            </span>
          </div>
        </div>

        <div className="mt-5 relative">
          <div
            className="h-5 w-full rounded-full overflow-hidden grid text-[10px] font-semibold"
            style={{ gridTemplateColumns: '40% 25% 10% 25%' }}
          >
            <div className="bg-slate-200 text-slate-600 flex items-center justify-center whitespace-nowrap overflow-hidden px-1">
              Under &lt;0.8
            </div>
            <div className="bg-emerald-500 text-white flex items-center justify-center whitespace-nowrap overflow-hidden px-1">
              Sweet Spot 0.8–1.3
            </div>
            <div className="bg-amber-400 text-amber-950 flex items-center justify-center whitespace-nowrap overflow-hidden px-1">
              1.3–1.5
            </div>
            <div className="bg-rose-500 text-white flex items-center justify-center whitespace-nowrap overflow-hidden px-1">
              High Risk &gt;1.5
            </div>
          </div>

          {/* Pin marker */}
          <div
            className="absolute -top-1 -translate-x-1/2 flex flex-col items-center pointer-events-none"
            style={{ left: `${pinPercent}%` }}
          >
            <div className="w-3.5 h-7 rounded-full bg-slate-950 border-2 border-white shadow-md" />
          </div>

          <div className="relative h-5 text-[11px] font-mono text-slate-400 mt-2">
            <span className="absolute" style={{ left: '0%' }}>0.0</span>
            <span className="absolute -translate-x-1/2" style={{ left: '40%' }}>0.8</span>
            <span className="absolute -translate-x-1/2" style={{ left: '65%' }}>1.3</span>
            <span className="absolute -translate-x-1/2" style={{ left: '75%' }}>1.5</span>
            <span className="absolute right-0">2.0</span>
          </div>
        </div>
      </div>

      {/* Deterministic Feedback Cards */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Deterministic Training Feedback & Coaching Signals
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Zero AI queries — every insight is rule-based with inspectable sports-science thresholds
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-full text-xs font-medium bg-slate-100 text-slate-700">
            {feedback.length} active signals
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {feedback.map((item) => {
            const style = SEVERITY_STYLES[item.severity];
            const Icon = style.icon;
            const isOpen = expandedId === item.id;

            return (
              <div
                key={item.id}
                className={`rounded-xl border p-4 flex flex-col justify-between transition-colors ${style.border}`}
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${style.iconColor}`} />
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900 leading-snug">
                          {item.title}
                        </h3>
                        <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                          {item.summary}
                        </p>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-mono font-semibold tabular-nums ${style.badge}`}
                      >
                        {item.metric_value}
                      </span>
                      <div className="text-[10px] text-slate-500 mt-0.5">{item.metric_label}</div>
                    </div>
                  </div>

                  <div className="mt-3 pt-3 border-t border-slate-200/70">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Actionable Guidance
                    </div>
                    <p className="text-xs text-slate-800 mt-1 leading-relaxed">
                      {item.recommendation}
                    </p>
                  </div>
                </div>

                <div className="mt-3 pt-2 border-t border-slate-200/60">
                  <button
                    type="button"
                    onClick={() => setExpandedId(isOpen ? null : item.id)}
                    className="flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    {isOpen ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                    <span>{isOpen ? 'Hide formula & threshold' : 'Why this fired (formula)'}</span>
                  </button>
                  {isOpen && (
                    <p className="mt-2 text-[11px] font-mono text-slate-600 bg-white/80 rounded-lg p-2.5 border border-slate-200/80 leading-relaxed">
                      {item.formula_explanation}
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
