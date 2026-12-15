const RUN_SPORTS = new Set(['Run', 'TrailRun', 'VirtualRun']);

/** Running sports: the only ones where pace-based metrics such as EF are comparable. */
export function isRunSport(sport: string): boolean {
  return RUN_SPORTS.has(sport);
}

export function formatPaceFromSpeed(speedMps: number, sportType: string): string {
  if (!Number.isFinite(speedMps) || speedMps <= 0.1) {
    return '—';
  }
  if (sportType === 'Ride' || sportType === 'VirtualRide') {
    return `${(speedMps * 3.6).toFixed(1)} km/h`;
  }
  if (sportType === 'Swim') {
    const secPer100m = 100 / speedMps;
    const mins = Math.floor(secPer100m / 60);
    const secs = Math.round(secPer100m % 60);
    return `${mins}:${String(secs).padStart(2, '0')} /100m`;
  }
  const secPerKm = 1000 / speedMps;
  return formatPaceSecPerKm(secPerKm);
}

/** Split "31.0 km/h" / "4:19 /km" into value and unit so tiles can style them apart. */
export function splitValueUnit(formatted: string): [string, string | undefined] {
  const cut = formatted.lastIndexOf(' ');
  return cut > 0 ? [formatted.slice(0, cut), formatted.slice(cut + 1)] : [formatted, undefined];
}

export function formatPaceSecPerKm(secPerKm: number | null): string {
  if (secPerKm === null || !Number.isFinite(secPerKm) || secPerKm <= 0) {
    return '—';
  }
  const mins = Math.floor(secPerKm / 60);
  const secs = Math.round(secPerKm % 60);
  if (secs === 60) {
    return `${mins + 1}:00 /km`;
  }
  return `${mins}:${String(secs).padStart(2, '0')} /km`;
}

export function formatDuration(seconds: number): string {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.round(seconds % 60);
  if (hrs > 0) {
    return `${hrs}h ${String(mins).padStart(2, '0')}m`;
  }
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

export function formatClockTime(seconds: number): string {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.round(seconds % 60);
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatDateShort(iso: string): string {
  const date = new Date(iso);
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
}

export function formatDateFull(iso: string): string {
  const date = new Date(iso);
  return date.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function getSportColor(sport: string): string {
  switch (sport) {
    case 'Run':
      return '#fc4c02';
    case 'TrailRun':
      return '#059669';
    case 'Ride':
    case 'VirtualRide':
      return '#2563eb';
    case 'Swim':
      return '#0891b2';
    default:
      return '#64748b';
  }
}

export function getSportBadgeClasses(sport: string): string {
  switch (sport) {
    case 'Run':
      return 'bg-orange-50 text-orange-700 border-orange-200';
    case 'TrailRun':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'Ride':
    case 'VirtualRide':
      return 'bg-blue-50 text-blue-700 border-blue-200';
    case 'Swim':
      return 'bg-cyan-50 text-cyan-700 border-cyan-200';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
}

/**
 * Decodes Google / Strava precision-5 encoded polylines into [lat, lng] coordinate pairs.
 */
export function decodePolyline(encoded: string): Array<[number, number]> {
  const coords: Array<[number, number]> = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    const dLat = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lat += dLat;

    shift = 0;
    result = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    const dLng = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lng += dLng;

    coords.push([lat / 1e5, lng / 1e5]);
  }

  return coords;
}
