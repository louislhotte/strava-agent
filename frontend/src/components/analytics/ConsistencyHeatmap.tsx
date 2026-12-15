import { useMemo } from 'react';
import type { HeatmapDay } from '../../types/api';

const LEVEL_COLORS = ['#f1f5f9', '#fed7aa', '#fdba74', '#f97316', '#c2410c'] as const;
const LEVEL_LABELS = ['Rest', '< 45', '45–84', '85–129', '≥ 130'] as const;
const WEEKDAY_LABELS = ['Mon', '', 'Wed', '', 'Fri', '', 'Sun'];
const CELL = 12;
const GAP = 3;

interface Cell {
  day: HeatmapDay | null;
}

/** GitHub-style training calendar: columns are Monday-based weeks, colour = daily load. */
export function ConsistencyHeatmap({ days }: { days: HeatmapDay[] }) {
  const { weeks, monthLabels } = useMemo(() => {
    const columns: Cell[][] = [];
    const labels: Array<{ col: number; label: string }> = [];
    if (days.length === 0) return { weeks: columns, monthLabels: labels };

    const first = new Date(`${days[0].date}T00:00:00`);
    const leading = (first.getDay() + 6) % 7; // Monday = 0
    const cells: Cell[] = [
      ...Array.from({ length: leading }, () => ({ day: null })),
      ...days.map((d) => ({ day: d })),
    ];
    for (let i = 0; i < cells.length; i += 7) {
      columns.push(cells.slice(i, i + 7));
    }

    let lastMonth = -1;
    columns.forEach((week, col) => {
      const firstReal = week.find((c) => c.day)?.day;
      if (!firstReal) return;
      const date = new Date(`${firstReal.date}T00:00:00`);
      if (date.getMonth() !== lastMonth && date.getDate() <= 7) {
        labels.push({ col, label: date.toLocaleDateString('en-US', { month: 'short' }) });
        lastMonth = date.getMonth();
      }
    });
    return { weeks: columns, monthLabels: labels };
  }, [days]);

  const width = weeks.length * (CELL + GAP);

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto">
        <div className="inline-flex gap-2">
          <div
            className="grid text-[10px] text-slate-400 pt-5"
            style={{ gridTemplateRows: `repeat(7, ${CELL}px)`, rowGap: GAP }}
          >
            {WEEKDAY_LABELS.map((label, i) => (
              <span key={i} className="leading-3">
                {label}
              </span>
            ))}
          </div>
          <div>
            <div className="relative h-5 text-[10px] text-slate-500" style={{ width }}>
              {monthLabels.map(({ col, label }) => (
                <span key={`${col}-${label}`} className="absolute" style={{ left: col * (CELL + GAP) }}>
                  {label}
                </span>
              ))}
            </div>
            <div className="flex" style={{ gap: GAP }} role="grid" aria-label="Daily training load calendar">
              {weeks.map((week, col) => (
                <div key={col} className="flex flex-col" style={{ gap: GAP }} role="row">
                  {week.map((cell, row) => {
                    const d = cell.day;
                    if (!d) return <span key={row} style={{ width: CELL, height: CELL }} />;
                    const title =
                      d.count === 0
                        ? `${d.date} · rest day`
                        : `${d.date} · ${d.count} session${d.count > 1 ? 's' : ''} · ${d.distance_km} km · ${d.moving_time_min} min · load ${d.load} (${d.sports.join(', ')})`;
                    return (
                      <span
                        key={row}
                        role="gridcell"
                        title={title}
                        aria-label={title}
                        className="rounded-[3px] hover:ring-2 hover:ring-slate-900/40"
                        style={{
                          width: CELL,
                          height: CELL,
                          backgroundColor: LEVEL_COLORS[d.intensity_level],
                        }}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
      <div className="flex items-center gap-2 text-[11px] text-slate-500">
        <span>Daily TRIMP load:</span>
        {LEVEL_COLORS.map((color, i) => (
          <span key={color} className="inline-flex items-center gap-1">
            <span className="w-3 h-3 rounded-[3px]" style={{ backgroundColor: color }} />
            {LEVEL_LABELS[i]}
          </span>
        ))}
      </div>
    </div>
  );
}
