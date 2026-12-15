import type { ZoneTimeBreakdown } from '../types/api';
import { formatDuration } from '../utils/format';

/** Stacked distribution bar plus per-zone rows (time in zone from HR streams). */
export function ZoneBars({ zones }: { zones: ZoneTimeBreakdown[] }) {
  const total = zones.reduce((s, z) => s + z.seconds, 0);
  if (total === 0) {
    return <p className="text-sm text-slate-500">No heart-rate data recorded for this session.</p>;
  }
  return (
    <div className="space-y-3">
      <div className="flex h-3 w-full rounded-full overflow-hidden" aria-hidden="true">
        {zones.map((z) => (
          <div key={z.zone} style={{ width: `${z.percentage}%`, backgroundColor: z.color }} />
        ))}
      </div>
      <ul className="space-y-1.5 text-xs">
        {zones.map((z) => (
          <li key={z.zone} className="grid grid-cols-[2.25rem_1fr_auto_3.5rem] items-center gap-2">
            <span className="flex items-center gap-1.5 font-semibold text-slate-800">
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: z.color }} />
              {z.zone}
            </span>
            <span className="text-slate-600 truncate">
              {z.label}{' '}
              <span className="font-mono text-[10px] text-slate-400">
                {z.min_hr}–{z.max_hr}
              </span>
            </span>
            <span className="text-slate-500 tabular-nums">{formatDuration(z.seconds)}</span>
            <span className="text-right font-semibold tabular-nums text-slate-900">
              {z.percentage}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
