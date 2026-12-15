import { useMemo } from 'react';
import { polylineToSvgPath } from '../utils/geo';
import { getSportColor } from '../utils/format';

interface RouteThumbnailProps {
  polyline: string | null;
  sportType: string;
  width?: number;
  height?: number;
}

/** Tiny dependency-free route preview drawn from Strava's summary_polyline. */
export function RouteThumbnail({ polyline, sportType, width = 56, height = 40 }: RouteThumbnailProps) {
  const path = useMemo(() => polylineToSvgPath(polyline, width, height), [polyline, width, height]);

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="rounded-md bg-slate-100 border border-slate-200 shrink-0"
      role="img"
      aria-label={path ? 'Route preview' : 'No GPS route'}
    >
      {path ? (
        <path
          d={path}
          fill="none"
          stroke={getSportColor(sportType)}
          strokeWidth={1.75}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      ) : (
        <text
          x={width / 2}
          y={height / 2 + 3}
          textAnchor="middle"
          className="fill-slate-400"
          style={{ fontSize: 8 }}
        >
          no GPS
        </text>
      )}
    </svg>
  );
}
