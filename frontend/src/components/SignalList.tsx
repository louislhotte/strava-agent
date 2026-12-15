import { AlertTriangle, CheckCircle2, Info, ShieldAlert } from 'lucide-react';
import type { FeedbackSignal } from '../types/api';

const SEVERITY = {
  positive: { icon: CheckCircle2, tone: 'text-emerald-600', ring: 'border-emerald-200 bg-emerald-50/40' },
  info: { icon: Info, tone: 'text-blue-600', ring: 'border-blue-200 bg-blue-50/40' },
  caution: { icon: AlertTriangle, tone: 'text-amber-600', ring: 'border-amber-200 bg-amber-50/50' },
  warning: { icon: ShieldAlert, tone: 'text-rose-600', ring: 'border-rose-200 bg-rose-50/50' },
} as const;

/** Compact rendering of rule-based signals, always showing the rule that fired. */
export function SignalList({ signals }: { signals: FeedbackSignal[] }) {
  return (
    <ul className="space-y-3">
      {signals.map((s) => {
        const style = SEVERITY[s.severity];
        const Icon = style.icon;
        return (
          <li key={s.id} className={`rounded-lg border p-3.5 ${style.ring}`}>
            <div className="flex items-start gap-2.5">
              <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${style.tone}`} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <h3 className="text-sm font-semibold text-slate-900">{s.title}</h3>
                  <span className="font-mono text-[11px] font-semibold text-slate-700">
                    {s.metric_label}: {s.metric_value}
                  </span>
                </div>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">{s.summary}</p>
                <p className="text-xs text-slate-800 mt-1.5 leading-relaxed">
                  <span className="font-semibold">Action: </span>
                  {s.recommendation}
                </p>
                <p className="mt-2 text-[11px] font-mono text-slate-500 leading-relaxed">
                  {s.formula_explanation}
                </p>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
