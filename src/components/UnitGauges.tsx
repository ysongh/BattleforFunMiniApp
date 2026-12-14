import { IconTarget } from '@tabler/icons-react';
import { useFrame } from '@react-three/fiber';
import type { RefObject } from 'react';
import { Vector3 } from 'three';
import { type ActiveMoves, sampleMove } from '../lib/movement';
import type { City, Tile, Unit } from '../types/game';

export type GaugeAnchors = Map<HTMLDivElement, [number, number]>;

interface GaugeProps {
  anchors: RefObject<GaugeAnchors>;
  grid: Tile[][];
  selectedUnit: Unit | null;
  attackRange: [number, number][];
  onTileClick: (x: number, y: number, screenX: number, screenY: number) => void;
  hoveredTile: string | null;
  cooldowns: Record<string, number>;
  moves?: ActiveMoves;
  now: number;
}

// Keep every label in the same React tree as the rest of the HUD.
export function UnitGauges({
  anchors, grid, selectedUnit, attackRange, onTileClick, hoveredTile, cooldowns, now, moves,
}: GaugeProps) {
  return grid.flatMap(row => row.map(({ unit, position, terrain }) => {
    const capture = terrain.isCity ? (terrain as City).captureProgress : 0;
    if (!unit && !capture) return null;
    const health = unit?.health ?? 0;
    const color = health > 55 ? '#52f6b0' : health > 25 ? '#ffc457' : '#ff556b';
    const seconds = unit ? Math.ceil(((cooldowns[unit.id] ?? 0) - now) / 1000) : 0;
    const [x, y] = position;
    const target = unit && attackRange.some(([tx, ty]) => tx === x && ty === y);
    const inspect = unit && !target && !moves?.[unit.id] && (selectedUnit?.id === unit.id || hoveredTile === position.join(','));
    return (
      <div
        key={unit?.id ?? position.join(',')}
        ref={node => {
          if (!node) return;
          anchors.current.set(node, position);
          return () => { anchors.current.delete(node); };
        }}
        className="unit-gauge"
        data-inspect={inspect || undefined}
        data-target={target || undefined}
        aria-label={unit ? `${unit.player} ${unit.type}, ${health} HP${seconds > 0 ? `, ${seconds}s cooldown` : ''}` : 'City'}
      >
        {target && (
          <button
            type="button"
            className="target-badge"
            aria-label={`Attack ${unit.type} at ${x + 1}, ${y + 1}, ${health} HP`}
            onClick={event => onTileClick(x, y, event.clientX, event.clientY)}
          >
            <IconTarget size={10} stroke={3} aria-hidden="true" />
            {health}
          </button>
        )}
        {inspect && <span>{health} HP</span>}
        {unit && seconds > 0 && !moves?.[unit.id] && <span className="unit-cooldown">{seconds}s</span>}
        {unit && (
          <div className="unit-health">
            <div style={{ width: `${health}%`, backgroundColor: color }} />
          </div>
        )}
        {capture > 0 && <progress className="city-capture" aria-label="City capture" value={capture} max={20} />}
      </div>
    );
  }));
}

// Project the bases into screen space without re-rendering React on camera motion.
const point = new Vector3();
export function PositionGauges({ anchors, grid, moves }: Pick<GaugeProps, 'anchors' | 'grid' | 'moves'>) {
  useFrame(({ camera, size }) => {
    const focalLength = size.height * camera.projectionMatrix.elements[5] / 2;
    const elevation = camera.matrixWorld.elements[9];
    const bearing = Math.atan2(camera.matrixWorld.elements[8], camera.matrixWorld.elements[10]);
    const dx = Math.round(Math.sin(bearing));
    const dz = Math.round(Math.cos(bearing));
    const now = performance.now();
    for (const [node, [x, z]] of anchors.current) {
      const unit = grid[z]?.[x]?.unit;
      const move = unit && moves?.[unit.id];
      const pose = move && sampleMove(move, now);
      point.set(pose?.x ?? x, 0.116, pose?.z ?? z).applyMatrix4(camera.matrixWorldInverse);
      const cell = focalLength / -point.z;
      point.applyMatrix4(camera.projectionMatrix);
      // Move the bar to the side of the base if another figure stands directly in front.
      const front = grid[z + dz]?.[x + dx]?.unit;
      const side = !move && front && elevation < 0.85 ? (front.player === 'Red' ? -0.32 : 0.32) : 0;
      const left = Math.round((point.x + 1) * size.width / 2 + cell * side);
      const offset = side ? 0.15 : node.hasAttribute('data-target') ? 0.43 : 0.3;
      const top = Math.round((1 - point.y) * size.height / 2 + cell * elevation * offset);
      const minScale = node.hasAttribute('data-inspect') ? 1 : 0.52;
      const scale = Math.min(1.2, Math.max(minScale, cell / 54)).toFixed(2);
      node.style.transform = `translate3d(${left}px, ${top}px, 0) translate(-50%, -50%) scale(${scale})`;
      const hidden = point.z > 1 || point.z < -1;
      if (node.hidden !== hidden) node.hidden = hidden;
    }
  });
  return null;
}
