import { useEffect, useRef } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { type ActiveMoves, sampleMove } from '../lib/movement';
import type { Tile, TerrainType } from '../types/game';

// ── Coordinate mapping ────────────────────────────────────────────────────
// Each grid cell occupies TILE_DEG × TILE_DEG degrees of fake lat/lng space.
// Row 0 is mapped to the northernmost latitude (highest lat value) so the
// minimap orientation matches the 3D board's "top = row 0" convention.

const TILE_DEG = 0.01;
const HALF = TILE_DEG / 2;

function gridToLngLat(x: number, y: number, gridSize: number): [number, number] {
  return [x * TILE_DEG, (gridSize - 1 - y) * TILE_DEG];
}

// ── Terrain palette (matches GameBoard3D) ─────────────────────────────────

const TERRAIN_FILL: Record<TerrainType, string> = {
  Plain:    '#86efac',
  Road:     '#d97706',
  Forest:   '#15803d',
  Mountain: '#6b7280',
  City:     '#fde68a',
  Water:    '#3b82f6',
};

// ── GeoJSON builders ──────────────────────────────────────────────────────

function buildTileCollection(grid: Tile[][]): GeoJSON.FeatureCollection<GeoJSON.Polygon, { color: string }> {
  const features: GeoJSON.Feature<GeoJSON.Polygon, { color: string }>[] = [];
  const gridSize = grid.length;
  for (let y = 0; y < grid.length; y++) {
    for (let x = 0; x < (grid[y]?.length ?? 0); x++) {
      const tile = grid[y][x];
      const [cx, cy] = gridToLngLat(x, y, gridSize);
      features.push({
        type: 'Feature',
        geometry: {
          type: 'Polygon',
          coordinates: [[
            [cx - HALF, cy - HALF],
            [cx + HALF, cy - HALF],
            [cx + HALF, cy + HALF],
            [cx - HALF, cy + HALF],
            [cx - HALF, cy - HALF],
          ]],
        },
        properties: { color: TERRAIN_FILL[tile.terrain.type] },
      });
    }
  }
  return { type: 'FeatureCollection', features };
}

function buildUnitCollection(grid: Tile[][], moves: ActiveMoves): GeoJSON.FeatureCollection<GeoJSON.Point, { color: string }> {
  const features: GeoJSON.Feature<GeoJSON.Point, { color: string }>[] = [];
  const gridSize = grid.length;
  const now = performance.now();
  for (let y = 0; y < grid.length; y++) {
    for (let x = 0; x < (grid[y]?.length ?? 0); x++) {
      const unit = grid[y][x]?.unit;
      if (!unit) continue;
      const move = moves[unit.id];
      const pose = move && sampleMove(move, now);
      const [cx, cy] = gridToLngLat(pose?.x ?? x, pose?.z ?? y, gridSize);
      features.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [cx, cy] },
        properties: {
          color: unit.player === 'Red' ? '#ef4444' : '#3b82f6',
        },
      });
    }
  }
  return { type: 'FeatureCollection', features };
}

// ── Helpers ───────────────────────────────────────────────────────────────

function pushData(map: maplibregl.Map, grid: Tile[][], moves: ActiveMoves) {
  (map.getSource('tiles') as maplibregl.GeoJSONSource).setData(buildTileCollection(grid));
  (map.getSource('units') as maplibregl.GeoJSONSource).setData(buildUnitCollection(grid, moves));
}

function fitGrid(map: maplibregl.Map, gridSize: number) {
  const maxIndex = Math.max(gridSize - 1, 0);
  map.fitBounds(
    [
      [-HALF, -HALF],
      [maxIndex * TILE_DEG + HALF, maxIndex * TILE_DEG + HALF],
    ],
    { padding: 5, animate: false },
  );
}

// ── Component ─────────────────────────────────────────────────────────────

interface MinimapOverlayProps {
  grid: Tile[][];
  moves: ActiveMoves;
}

export default function MinimapOverlay({ grid, moves }: MinimapOverlayProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef       = useRef<maplibregl.Map | null>(null);
  const loadedRef    = useRef(false);
  const latest = useRef({ grid, moves });
  const fittedSize   = useRef(0);

  // Keep a ref to the latest grid so the 'load' callback always sees current data.
  useEffect(() => { latest.current = { grid, moves }; }, [grid, moves]);

  // Initialise the MapLibre map once.
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      // Minimal offline style — no external tile servers required.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      style: {
        version: 8,
        sources: {},
        layers: [{
          id: 'background',
          type: 'background',
          paint: { 'background-color': '#0f172a' },
        }],
      } as maplibregl.StyleSpecification,
      // Start with a 10×10 frame; fitGrid updates this as soon as the real grid arrives.
      bounds: [
        [-HALF,                 -HALF                ],
        [9 * TILE_DEG + HALF,   9 * TILE_DEG + HALF  ],
      ],
      fitBoundsOptions: { padding: 4, animate: false },
      interactive: false,
      attributionControl: false,
    });

    map.on('load', () => {
      // Terrain tile polygons
      map.addSource('tiles', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({
        id: 'tiles-fill',
        type: 'fill',
        source: 'tiles',
        paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.92 },
      });
      map.addLayer({
        id: 'tiles-outline',
        type: 'line',
        source: 'tiles',
        paint: { 'line-color': '#00000040', 'line-width': 0.5 },
      });

      // Unit dots
      map.addSource('units', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({
        id: 'units-circle',
        type: 'circle',
        source: 'units',
        paint: {
          'circle-radius': 4,
          'circle-color': ['get', 'color'],
          'circle-stroke-width': 1.5,
          'circle-stroke-color': '#ffffff',
        },
      });

      loadedRef.current = true;

      // Hydrate immediately if grid is already available.
      const { grid, moves } = latest.current;
      if (grid.length > 0) {
        pushData(map, grid, moves);
        fitGrid(map, grid.length);
        fittedSize.current = grid.length;
      }
    });

    const ro = new ResizeObserver(() => map.resize());
    ro.observe(containerRef.current);

    mapRef.current = map;
    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      loadedRef.current = false;
    };
  }, []);

  // Sync unit positions whenever game state changes.
  useEffect(() => {
    if (!mapRef.current || !loadedRef.current || grid.length === 0) return;
    pushData(mapRef.current, grid, moves);
    if (fittedSize.current !== grid.length) {
      fitGrid(mapRef.current, grid.length);
      fittedSize.current = grid.length;
    }
  }, [grid, moves]);

  // Only stream the dots while a move is active. Terrain stays static.
  useEffect(() => {
    if (!Object.keys(moves).length) return;
    const timer = window.setInterval(() => {
      const source = mapRef.current?.getSource<maplibregl.GeoJSONSource>('units');
      source?.setData(buildUnitCollection(grid, moves));
    }, 50);
    return () => window.clearInterval(timer);
  }, [grid, moves]);

  return (
    <div
      className="absolute bottom-3 left-3 sm:left-auto sm:right-3 z-10 overflow-hidden rounded-xl border border-white/20 bg-slate-950 shadow-[0_14px_36px_rgba(0,0,0,0.35)]"
      aria-label="North-up tactical minimap"
    >
      {/* MapLibre canvas */}
      <div ref={containerRef} className="h-28 w-28 sm:h-36 sm:w-36" />
      {/* Label */}
      <span className="pointer-events-none absolute left-1.5 top-1.5 select-none rounded-md border border-white/10 bg-slate-950/75 px-1.5 py-1 text-[8px] font-black tracking-[0.12em] text-white backdrop-blur">
        TACTICAL MAP
      </span>
      <span className="pointer-events-none absolute right-1.5 top-1.5 grid h-5 w-5 select-none place-items-center rounded-full border border-white/20 bg-slate-950/75 text-[8px] font-black text-cyan-200 backdrop-blur">
        N
      </span>
    </div>
  );
}
