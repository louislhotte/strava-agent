import { decodePolyline } from './format';

export interface ProjectedRoute {
  points: Array<[number, number]>;
  width: number;
  height: number;
}

/**
 * Equirectangular projection of a lat/lng route into a padded SVG box. Longitude is
 * scaled by cos(latitude) so loops keep their real-world aspect ratio.
 */
export function projectRoute(
  coords: Array<[number, number]>,
  width: number,
  height: number,
  padding = 4,
): ProjectedRoute {
  if (coords.length === 0) return { points: [], width, height };

  const meanLat = coords.reduce((s, [lat]) => s + lat, 0) / coords.length;
  const kx = Math.cos((meanLat * Math.PI) / 180);
  const xs = coords.map(([, lng]) => lng * kx);
  const ys = coords.map(([lat]) => lat);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const spanX = maxX - minX || 1e-9;
  const spanY = maxY - minY || 1e-9;
  const scale = Math.min((width - padding * 2) / spanX, (height - padding * 2) / spanY);
  const offsetX = (width - spanX * scale) / 2;
  const offsetY = (height - spanY * scale) / 2;

  return {
    width,
    height,
    points: coords.map((_, i) => [
      offsetX + (xs[i] - minX) * scale,
      height - (offsetY + (ys[i] - minY) * scale),
    ]),
  };
}

export function polylineToSvgPath(encoded: string | null, width: number, height: number): string | null {
  if (!encoded) return null;
  let coords: Array<[number, number]>;
  try {
    coords = decodePolyline(encoded);
  } catch (err) {
    console.error('Failed to decode activity polyline', err);
    return null;
  }
  const { points } = projectRoute(coords, width, height);
  if (points.length < 2) return null;
  return points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
}
