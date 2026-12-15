import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { MapPinOff } from 'lucide-react';

interface ActivityMapProps {
  coords: Array<[number, number]>;
  color: string;
  /** Position to highlight, e.g. the point hovered in the stream charts. */
  highlight: [number, number] | null;
}

const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

export function ActivityMap({ coords, color, highlight }: ActivityMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const markerRef = useRef<L.CircleMarker | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || coords.length < 2) return;

    const map = L.map(container, { scrollWheelZoom: false, attributionControl: true });
    L.tileLayer(TILE_URL, {
      attribution: TILE_ATTRIBUTION,
      maxZoom: 19,
      className: 'map-tiles-muted',
    }).addTo(map);

    // White casing under the route keeps it legible over busy map areas.
    L.polyline(coords, { color: '#ffffff', weight: 7, opacity: 0.9 }).addTo(map);
    const route = L.polyline(coords, { color, weight: 4, opacity: 0.95 }).addTo(map);

    const endpoint = (latlng: [number, number], fill: string, label: string) =>
      L.circleMarker(latlng, { radius: 6, color: '#ffffff', weight: 2, fillColor: fill, fillOpacity: 1 })
        .bindTooltip(label)
        .addTo(map);
    endpoint(coords[coords.length - 1], '#dc2626', 'Finish');
    endpoint(coords[0], '#16a34a', 'Start');

    markerRef.current = L.circleMarker(coords[0], {
      radius: 7,
      color: '#0f172a',
      weight: 3,
      fillColor: '#ffffff',
      fillOpacity: 0,
      opacity: 0,
    }).addTo(map);

    map.fitBounds(route.getBounds(), { padding: [24, 24] });

    return () => {
      markerRef.current = null;
      map.remove();
    };
  }, [coords, color]);

  useEffect(() => {
    const marker = markerRef.current;
    if (!marker) return;
    if (highlight) {
      marker.setLatLng(highlight);
      marker.setStyle({ opacity: 1, fillOpacity: 1 });
      marker.bringToFront();
    } else {
      marker.setStyle({ opacity: 0, fillOpacity: 0 });
    }
  }, [highlight]);

  if (coords.length < 2) {
    return (
      <div className="h-full min-h-64 rounded-lg bg-slate-100 border border-dashed border-slate-300 flex flex-col items-center justify-center text-slate-500 text-sm gap-2">
        <MapPinOff className="w-6 h-6 text-slate-400" />
        No GPS track — indoor or pool session
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="h-full min-h-64 rounded-lg overflow-hidden border border-slate-200 z-0"
      role="region"
      aria-label="Activity route map"
    />
  );
}
