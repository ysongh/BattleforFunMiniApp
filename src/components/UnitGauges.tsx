import { IconAlertTriangleFilled, IconArrowDown, IconHeartPlus, IconSkull, IconTarget, IconUserPlus } from '@tabler/icons-react';
import { useFrame } from '@react-three/fiber';
import { type RefObject, useEffect, useRef, useState } from 'react';
import { Vector3 } from 'three';
import { type ActiveMoves, sampleMove } from '../lib/movement';
import { healAmount } from '../lib/support';
import type { AttackPreview, BoardTarget, City, Tile, Unit } from '../types/game';
import type { EnemyRange } from '../lib/grid';

export type GaugeAnchors = Map<HTMLDivElement, [number, number]>;

const badges = {
  attack: { label: 'Attack', Icon: IconTarget, size: 10 },
  heal: { label: 'Heal', Icon: IconHeartPlus, size: 12 },
  load: { label: 'Load', Icon: IconUserPlus, size: 13 },
  board: { label: 'Board', Icon: IconUserPlus, size: 13 },
  unload: { label: 'Unload', Icon: IconArrowDown, size: 16 },
};

interface GaugeProps {
  anchors: RefObject<GaugeAnchors>;
  grid: Tile[][];
  selectedUnit: Unit | null;
  enemyRange: EnemyRange | null;
  targets: ReadonlyMap<string, BoardTarget>;
  previewId?: string;
  onPreview: (unitId: string) => void;
  onTileClick: (x: number, y: number, screenX: number, screenY: number) => void;
  hoveredTile: string | null;
  cooldowns: Record<string, number>;
  moves?: ActiveMoves;
  now: number;
}

function describeAttack({ damage, defenderHP, counterDamage, attacker, attackerHP }: AttackPreview) {
  const hit = defenderHP ? `${defenderHP} HP left` : 'destroyed';
  const counter = counterDamage
    ? `counterattack deals ${counterDamage} damage, your ${attacker.type} ${attackerHP ? `${attackerHP} HP left` : 'destroyed'}`
    : 'no counterattack';
  return `, ${damage} damage, ${hit}, ${counter}`;
}

function HealthGain({ health }: { health: number }) {
  const previous = useRef(health);
  const [gain, setGain] = useState(0);
  useEffect(() => {
    const diff = health - previous.current;
    previous.current = health;
    setGain(Math.max(0, diff));
    if (diff <= 0) return;
    const timer = window.setTimeout(() => setGain(0), 1350);
    return () => window.clearTimeout(timer);
  }, [health]);
  return gain > 0 ? <span className="health-gain">+{gain} HP</span> : null;
}

// Keep every label in the same React tree as the rest of the HUD.
export function UnitGauges({
  anchors, grid, selectedUnit, targets, enemyRange, previewId, onPreview, onTileClick, hoveredTile, cooldowns, now, moves,
}: GaugeProps) {
  return grid.flatMap(row => row.map(({ unit, position, terrain }) => {
    const capture = terrain.isCity ? (terrain as City).captureProgress : 0;
    const order = targets.get(position.join(','));
    const target = order?.action;
    const preview = order?.action === 'attack' ? order.preview : undefined;
    const showPreview = preview && (() => onPreview(preview.defender.id));
    if (!unit && !capture && !target) return null;
    const health = unit?.health ?? 0;
    const color = health > 55 ? '#52f6b0' : health > 25 ? '#ffc457' : '#ff556b';
    const seconds = unit ? Math.ceil(((cooldowns[unit.id] ?? 0) - now) / 1000) : 0;
    const [x, y] = position;
    const threats = unit?.player === 'Red' ? enemyRange?.counts[y][x] ?? 0 : 0;
    const focused = unit && enemyRange?.source?.id === unit.id;
    const badge = target && badges[target];
    const healing = target === 'heal';
    const gain = unit && healing ? healAmount(unit) : 0;
    const location = `at ${x + 1}, ${y + 1}`;
    const aboard = unit?.passenger ? `, Infantry aboard, ${unit.passenger.health} HP` : '';
    // The action panel already shows the acting unit's HP. Leave room for nearby badges.
    const choosing = selectedUnit?.id === unit?.id && targets.size > 0;
    const inspect = unit && !target && !choosing && !moves?.[unit.id] && (selectedUnit?.id === unit.id || hoveredTile === position.join(','));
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
        data-target={target ?? undefined}
        data-range-source={focused || undefined}
        data-threats={threats || undefined}
        data-preview={(preview && preview.defender.id === previewId) || undefined}
        aria-label={unit ? `${unit.player} ${unit.type}, ${health} HP${seconds > 0 ? `, ${seconds}s cooldown` : ''}${aboard}${threats ? `, in range of ${threats} ${threats === 1 ? 'enemy' : 'enemies'}` : ''}` : terrain.type}
      >
        {threats > 0 && !target && (
          <IconAlertTriangleFilled className="threat-warning" size={14} aria-hidden="true" />
        )}
        {badge && (
          <button
            type="button"
            className="target-badge"
            aria-label={unit
              ? `${badge.label} ${unit.type} ${location}, ${health} HP${healing ? `, restore ${gain} HP` : ''}${aboard}${preview ? describeAttack(preview) : ''}`
              : `Unload Infantry on ${terrain.type} ${location}`}
            onPointerEnter={showPreview}
            onFocus={showPreview}
            onClick={event => onTileClick(x, y, event.clientX, event.clientY)}
          >
            {preview?.defenderHP === 0
              ? <IconSkull size={12} stroke={2.5} aria-hidden="true" />
              : <badge.Icon size={badge.size} stroke={3} aria-hidden="true" />}
            {target === 'board' ? 'Board' : preview ? `−${preview.damage}` : unit && (healing ? `+${gain}` : health)}
          </button>
        )}
        {unit && <HealthGain health={health} />}
        {inspect && <span>{health} HP</span>}
        {inspect && unit.passenger && <span className="col-span-full text-violet-200">1 aboard</span>}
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
      const drop = node.dataset.target === 'unload';
      const side = !drop && !move && front && elevation < 0.85 ? (front.player === 'Red' ? -0.32 : 0.32) : 0;
      const left = Math.round((point.x + 1) * size.width / 2 + cell * side);
      const offset = drop ? (front ? -0.16 : 0) : side ? 0.15 : node.hasAttribute('data-target') ? 0.43 : 0.3;
      const top = Math.round((1 - point.y) * size.height / 2 + cell * elevation * offset);
      const minScale = node.hasAttribute('data-inspect') ? 1 : 0.52;
      const scale = Math.min(1.2, Math.max(minScale, cell / (node.dataset.target === 'attack' ? 46 : 54))).toFixed(2);
      node.style.transform = `translate3d(${left}px, ${top}px, 0) translate(-50%, -50%) scale(${scale})`;
      const hidden = point.z > 1 || point.z < -1;
      if (node.hidden !== hidden) node.hidden = hidden;
    }
  });
  return null;
}
