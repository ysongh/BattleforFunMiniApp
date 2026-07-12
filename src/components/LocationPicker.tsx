import { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';

// ── Presets ───────────────────────────────────────────────────────────────

export interface Preset {
  name: string;
  lng: number;
  lat: number;
}

export const PRESETS: Preset[] = [
  { name: 'NYC — Central Park',  lng: -73.9712, lat: 40.7831 },
  { name: 'Paris — Eiffel Tower', lng: 2.2945,   lat: 48.8584 },
  { name: 'London — Westminster', lng: -0.1276,  lat: 51.5074 },
  { name: 'Tokyo — Shibuya',      lng: 139.7006, lat: 35.6595 },
  { name: 'Rome — Colosseum',     lng: 12.4922,  lat: 41.8902 },
  { name: 'San Francisco — Downtown', lng: -122.4194, lat: 37.7749 },
];

function formatCoordinate(value: number, positive: string, negative: string) {
  return `${Math.abs(value).toFixed(4)}° ${value >= 0 ? positive : negative}`;
}

// ── Style ─────────────────────────────────────────────────────────────────

const MAP_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {
    osm: {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    },
  },
  layers: [
    { id: 'bg', type: 'background', paint: { 'background-color': '#d4e9c8' } },
    { id: 'osm', type: 'raster', source: 'osm' },
  ],
};

// ── Props ─────────────────────────────────────────────────────────────────

interface LocationPickerProps {
  value: [number, number];
  onChange: (lngLat: [number, number]) => void;
}

// ── Component ─────────────────────────────────────────────────────────────

export default function LocationPicker({ value, onChange }: LocationPickerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef       = useRef<maplibregl.Map | null>(null);
  const markerRef    = useRef<maplibregl.Marker | null>(null);
  const onChangeRef  = useRef(onChange);
  const valueRef     = useRef(value);

  // Keep latest onChange so the click handler always calls the current one.
  useEffect(() => { onChangeRef.current = onChange; }, [onChange]);
  useEffect(() => { valueRef.current = value; }, [value]);

  const [display, setDisplay] = useState<[number, number]>(value);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let map: maplibregl.Map | null = null;

    const init = () => {
      if (map || !containerRef.current) return;
      if (containerRef.current.clientWidth === 0 || containerRef.current.clientHeight === 0) return;

      map = new maplibregl.Map({
        container: containerRef.current,
        style: MAP_STYLE,
        center: valueRef.current,
        zoom: 13,
        attributionControl: { compact: true },
      });

      map.once('load', () => map?.resize());
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

      // Drop a marker at the current value
      const marker = new maplibregl.Marker({ color: '#ef4444', draggable: true })
        .setLngLat(valueRef.current)
        .addTo(map);
      markerRef.current = marker;

      marker.on('dragend', () => {
        const { lng, lat } = marker.getLngLat();
        setDisplay([lng, lat]);
        onChangeRef.current([lng, lat]);
      });

      // Click anywhere → move marker there
      map.on('click', (e) => {
        const ll: [number, number] = [e.lngLat.lng, e.lngLat.lat];
        markerRef.current?.setLngLat(ll);
        setDisplay(ll);
        onChangeRef.current(ll);
      });

      mapRef.current = map;
    };

    init();
    const ro = new ResizeObserver(init);
    ro.observe(el);

    return () => {
      ro.disconnect();
      map?.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
  // Only run once on mount — the map owns its state after init; parent updates
  // come back through presets via flyTo below.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // When the parent changes `value` (preset click), fly to that location
  useEffect(() => {
    setDisplay(value);
    if (!mapRef.current || !markerRef.current) return;
    const [lng, lat] = value;
    const cur = markerRef.current.getLngLat();
    if (Math.abs(cur.lng - lng) < 1e-6 && Math.abs(cur.lat - lat) < 1e-6) return;
    markerRef.current.setLngLat(value);
    mapRef.current.flyTo({ center: value, zoom: 13, speed: 1.6 });
  }, [value]);

  const selectPreset = (preset: Preset) => {
    const next: [number, number] = [preset.lng, preset.lat];
    markerRef.current?.setLngLat(next);
    mapRef.current?.flyTo({ center: next, zoom: 13, speed: 1.6 });
    setDisplay(next);
    onChangeRef.current(next);
  };

  const activePreset = PRESETS.find(
    preset => Math.abs(preset.lng - display[0]) < 0.00001 && Math.abs(preset.lat - display[1]) < 0.00001,
  );

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="relative min-w-0 overflow-hidden rounded-xl border border-slate-600/50 bg-slate-900 shadow-[0_18px_38px_rgba(0,0,0,0.22)]">
        <div
          ref={containerRef}
          role="region"
          aria-label="Interactive battle location map. Click to place the marker, or choose a preset below."
          className="h-[320px] w-full sm:h-[400px] lg:h-[480px]"
        />
        <div className="pointer-events-none absolute left-3 top-3 z-10 rounded-lg border border-white/20 bg-slate-950/80 px-3 py-2 text-[11px] font-bold text-white shadow-lg backdrop-blur-md">
          Click anywhere to deploy
        </div>
        <div
          className="pointer-events-none absolute bottom-3 left-3 z-10 max-w-[calc(100%-1.5rem)] rounded-lg border border-white/15 bg-slate-950/85 px-3 py-2 shadow-lg backdrop-blur-md"
          aria-live="polite"
        >
          <p className="truncate text-xs font-bold text-white">{activePreset?.name ?? 'Custom coordinates'}</p>
          <p className="mt-0.5 font-mono text-[10px] tabular-nums text-slate-300">
            {formatCoordinate(display[1], 'N', 'S')} · {formatCoordinate(display[0], 'E', 'W')}
          </p>
        </div>
      </div>

      <div>
        <div className="mb-2.5 flex items-center justify-between gap-3">
          <p className="hud-label">Quick deployment</p>
          <p className="text-[10px] text-slate-500">6 global zones</p>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {PRESETS.map(preset => {
            const active = activePreset?.name === preset.name;
            const [city, landmark] = preset.name.split(' — ');
            return (
            <button
              key={preset.name}
              type="button"
              aria-pressed={active}
              onClick={() => selectPreset(preset)}
              className={`focus-ring min-h-11 min-w-0 overflow-hidden rounded-lg border px-2.5 py-2 text-left text-[11px] font-semibold leading-4 transition ${
                active
                  ? 'border-cyan-400/60 bg-cyan-400/10 text-cyan-100'
                  : 'border-slate-700/70 bg-slate-950/40 text-slate-300 hover:border-slate-500 hover:bg-slate-800/70'
              }`}
            >
              <span className="block truncate">{city}</span>
              <span className="block truncate text-[9px] font-medium text-slate-500">{landmark}</span>
            </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
