import { useRef, useState, useEffect } from 'react';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { BoardTarget, Tile, Unit, TerrainType, TargetAction } from '../types/game';
import type { MapLibreBackdropHandle } from './MapLibreBackdrop';
import { type ActiveMoves, type UnitMove, sampleMove } from '../lib/movement';
import { MovementTrail } from './MovementTrail';
import { terrainGeometry } from './terrainModels';
import type { EnemyRange } from '../lib/grid';
import EnemyRangeOverlay from './EnemyRangeOverlay';
import { UnitGauges, PositionGauges, type GaugeAnchors } from './UnitGauges';
import { FIGURE_Y, targetColors, UnitModel, UnitPiece } from './UnitPiece';

// ── Terrain visual config ──────────────────────────────────────────────────


const TERRAIN_HEIGHT: Record<TerrainType, number> = {
  Plain: 0.12,
  Road: 0.06,
  Forest: 0.18,
  Mountain: 0.55,
  City: 0.15,
  Water: 0.04,
};

const terrainPaint = new THREE.MeshPhongMaterial({
  vertexColors: true,
  flatShading: true,
  color: new THREE.Color(2.15, 2.15, 2.15),
  specular: '#202637',
});
const hitPlane = new THREE.PlaneGeometry(0.96, 0.96);
const hitMaterial = new THREE.MeshBasicMaterial({ visible: false });
const highlightFrame = new THREE.RingGeometry(0.626, 0.679, 4, 1, Math.PI / 4);
const contact = new THREE.CircleGeometry(0.474, 16);
const blockShadow = new THREE.PlaneGeometry(0.873, 0.85);
const shadow = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.18, color: '#152330', depthWrite: false });

// ── Single tile ────────────────────────────────────────────────────────────

interface TileProps {
  tile: Tile;
  grid: Tile[][];
  isSelected: boolean;
  isMovement: boolean;
  targetAction?: TargetAction;
  isHovered: boolean;
  cooling: boolean;
  move?: UnitMove;
  boardingMove?: UnitMove;
  onRoute: boolean;
  onClick: (e: ThreeEvent<MouseEvent>) => void;
  onPointerOver: (e: ThreeEvent<PointerEvent>) => void;
  onPointerOut: (e: ThreeEvent<PointerEvent>) => void;
}

function Tile3D({ tile, grid, isSelected, isMovement, targetAction, isHovered, cooling, move, boardingMove, onRoute, ...events }: TileProps) {
  const [gx, gy] = tile.position;
  const { unit, terrain } = tile;
  const scenery = terrainGeometry(tile, grid);
  const raised = terrain.type === 'Forest' || terrain.type === 'Mountain' || terrain.type === 'City';
  const compact = raised && (!!unit || onRoute || targetAction === 'unload');
  const angle = terrain.type === 'Mountain' || terrain.type === 'Forest' ? gx * 1.35 + gy * 2.19 : 0;

  const highlightColor = isSelected ? '#facc15' : isMovement ? '#60a5fa' : targetAction ? targetColors[targetAction] : null;

  return (
    <group position={[gx, 0, gy]}>
      <mesh
        geometry={hitPlane}
        material={hitMaterial}
        position={[0, 0.09, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        {...events}
      />

      {/* Keep roads and water continuous. Only tall scenery yields to passing pieces. */}
      {scenery && (
        <group
          position={compact ? [unit?.player === 'Blue' ? 0.3 : -0.3, 0, -0.3] : [0, 0, 0]}
          scale={compact ? 0.44 : 1}
        >
          {raised && (
            <mesh
              geometry={terrain.isCity ? blockShadow : contact}
              material={shadow}
              rotation={[-Math.PI / 2, 0, 0]}
              position={[-0.028, 0.003, 0.018]}
            />
          )}
          <mesh geometry={scenery} material={terrainPaint} rotation-y={angle} {...(raised ? events : {})} />
        </group>
      )}

      {(highlightColor || isHovered) && (
        <mesh geometry={highlightFrame} rotation={[-Math.PI / 2, 0, 0]} position-y={0.078}>
          <meshBasicMaterial color={isHovered ? '#ffffff' : highlightColor ?? '#ffffff'} />
        </mesh>
      )}

      {/* Highlight overlay */}
      {highlightColor && (
        <mesh position={[0, 0.045, 0]}>
          <boxGeometry args={[0.96, 0.03, 0.96]} />
          <meshLambertMaterial color={highlightColor} transparent opacity={targetAction && targetAction !== 'unload' ? 0.3 : 0.65} />
        </mesh>
      )}

      {/* Hover overlay */}
      {isHovered && (
        <mesh position={[0, 0.06, 0]}>
          <boxGeometry args={[0.96, 0.03, 0.96]} />
          <meshLambertMaterial color="#ffffff" transparent opacity={0.28} />
        </mesh>
      )}

      {unit && (
        <UnitPiece
          unit={unit}
          selected={isSelected}
          targetAction={targetAction}
          hovered={isHovered}
          cooling={cooling}
          move={move}
          {...events}
        />
      )}
      {unit?.passenger && boardingMove && (
        <UnitPiece
          unit={{ ...unit.passenger, position: unit.position }}
          move={boardingMove}
          boarding
          selected={false}
          hovered={false}
          cooling={false}
          {...events}
        />
      )}
    </group>
  );
}

// ── Death animation component ──────────────────────────────────────────────

interface DyingEntry {
  unit: Unit;
  gx: number;
  gy: number;
  startTime: number;
}

const DEATH_DURATION = 600; // ms

// ── Smoke particles ────────────────────────────────────────────────────────

const SMOKE_COUNT = 7;

// Stable per-particle random offsets (generated once per mount)
function makeParticles() {
  return Array.from({ length: SMOKE_COUNT }, (_, id) => ({
    id,
    dx: (Math.random() - 0.5) * 0.6,
    dz: (Math.random() - 0.5) * 0.6,
    speed: 0.9 + Math.random() * 0.8,
    size: 0.06 + Math.random() * 0.07,
    delay: Math.random() * 0.25, // fraction of DEATH_DURATION before this puff appears
  }));
}

function SmokeParticles({ startTime }: { startTime: number }) {
  const refs = useRef<(THREE.Mesh | null)[]>([]);
  const [particles] = useState(makeParticles);

  useFrame(() => {
    const elapsed = (performance.now() - startTime) / DEATH_DURATION; // 0..1+

    particles.forEach((p, i) => {
      const mesh = refs.current[i];
      if (!mesh) return;

      const localT = Math.max(0, (elapsed - p.delay) / (1 - p.delay));
      if (localT <= 0) { mesh.visible = false; return; }

      const t = Math.min(localT, 1);
      mesh.visible = true;
      mesh.position.set(p.dx * t, 0.6 + p.speed * t, p.dz * t);
      mesh.scale.setScalar(1 + t * 0.8);

      const mat = mesh.material as THREE.MeshLambertMaterial;
      mat.opacity = (1 - t) * 0.55;
    });
  });

  return (
    <>
      {particles.map((p, i) => (
        <mesh
          key={p.id}
          ref={el => { refs.current[i] = el; }}
          visible={false}
        >
          <sphereGeometry args={[p.size, 6, 6]} />
          <meshLambertMaterial color="white" transparent opacity={0} depthWrite={false} />
        </mesh>
      ))}
    </>
  );
}

function DyingUnit({ entry, onDone }: { entry: DyingEntry; onDone: (id: string) => void }) {
  const groupRef = useRef<THREE.Group>(null);
  const done = useRef(false);

  useFrame(() => {
    if (done.current || !groupRef.current) return;
    const elapsed = performance.now() - entry.startTime;
    const t = Math.min(elapsed / DEATH_DURATION, 1);

    groupRef.current.scale.set(1 - t * 0.8, 1 - t, 1 - t * 0.8);
    groupRef.current.position.y = FIGURE_Y - t * 0.15;
    groupRef.current.rotation.z = t * (Math.PI / 3);

    groupRef.current.traverse(obj => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh && mesh.material) {
        const mat = mesh.material as THREE.Material;
        if (!mat.transparent) {
          mat.transparent = true;
          mat.needsUpdate = true;
        }
        mat.opacity = 1 - t;
      }
    });

    if (t >= 1) {
      done.current = true;
      onDone(entry.unit.id);
    }
  });

  const { unit, gx, gy } = entry;

  return (
    <group ref={groupRef} position={[gx, FIGURE_Y, gy]}>
      <SmokeParticles startTime={entry.startTime} />
      <UnitModel unit={unit} />
    </group>
  );
}

// ── Attack animations ──────────────────────────────────────────────────────

const PROJECTILE_DURATION = 450; // ms — travel time attacker → defender
const FLASH_DURATION = 280;      // ms — impact flash fade

function Projectile({ attackerPos, defenderPos, ah, dh, startTime }: {
  attackerPos: [number, number];
  defenderPos: [number, number];
  ah: number;
  dh: number;
  startTime: number;
}) {
  const meshRef = useRef<THREE.Mesh>(null);

  const pdx = defenderPos[0] - attackerPos[0];
  const pdz = defenderPos[1] - attackerPos[1];
  const dist = Math.sqrt(pdx * pdx + pdz * pdz);
  const isStraight = dist <= 1.5; // close-range (range-1) attacks fire flat
  const arcHeight = isStraight ? 0 : 1.2 + dist * 0.35;
  const duration = isStraight ? PROJECTILE_DURATION * 0.55 : PROJECTILE_DURATION;

  useFrame(() => {
    if (!meshRef.current) return;
    const elapsed = performance.now() - startTime;
    const t = Math.min(elapsed / duration, 1);

    const x = attackerPos[0] + pdx * t;
    const z = attackerPos[1] + pdz * t;
    const baseY = ah + (dh - ah) * t + 0.35; // start slightly above tile
    const arcY = isStraight ? 0 : Math.sin(t * Math.PI) * arcHeight;

    meshRef.current.position.set(x, baseY + arcY, z);
    meshRef.current.visible = t < 1;
  });

  return (
    <mesh ref={meshRef} position={[attackerPos[0], ah + 0.35, attackerPos[1]]} visible={false}>
      <sphereGeometry args={[0.08, 8, 8]} />
      <meshLambertMaterial color="#f97316" />
    </mesh>
  );
}

function ImpactFlash({ defenderPos, h, startTime, delay }: {
  defenderPos: [number, number];
  h: number;
  startTime: number;
  delay: number;
}) {
  const meshRef = useRef<THREE.Mesh>(null);

  useFrame(() => {
    if (!meshRef.current) return;
    const elapsed = performance.now() - (startTime + delay);
    if (elapsed < 0) { meshRef.current.visible = false; return; }
    const t = Math.min(elapsed / FLASH_DURATION, 1);
    meshRef.current.visible = true;
    const mat = meshRef.current.material as THREE.MeshLambertMaterial;
    mat.opacity = (1 - t) * 0.9;
    meshRef.current.scale.setScalar(1 + t * 0.8);
  });

  return (
    <mesh
      ref={meshRef}
      position={[defenderPos[0], h + 0.04, defenderPos[1]]}
      rotation={[-Math.PI / 2, 0, 0]}
      visible={false}
    >
      <planeGeometry args={[0.9, 0.9]} />
      <meshLambertMaterial color="#fbbf24" transparent opacity={0} depthWrite={false} />
    </mesh>
  );
}

// ── Canvas transparency helper ────────────────────────────────────────────
// Runs inside the Canvas context so it has access to the live WebGLRenderer.
// Using useThree + useEffect is more reliable than the outer onCreated prop
// because it runs after the first commit and isn't reset by R3F internals.
function SceneClear() {
  const { gl, scene } = useThree();
  useEffect(() => {
    gl.setClearColor(0x000000, 0);
    scene.background = null;
  }, [gl, scene]);
  return null;
}

// ── Grid scene (inside Canvas) ─────────────────────────────────────────────

interface GridSceneProps extends GameBoard3DProps {
  hoveredTile: string | null;
  setHoveredTile: React.Dispatch<React.SetStateAction<string | null>>;
}

function GridScene({
  grid, selectedUnit, movementRange, targets, unitCooldowns, now, enemyRange, onEnemyHover,
  onTileClick, onPreview, attackEvent, mapBackdropRef, hoveredTile, setHoveredTile, moves = {},
}: GridSceneProps) {
  const moveSet = new Set(movementRange.map(([x, y]) => `${x},${y}`));

  // Grid-size-aware camera config. For a 10×10 grid this reproduces the
  // original values: target (4.5, 0, 4.5), initial camera ~[4.5, 13, 16], maxDistance 24.
  const N = grid.length || 10;
  const center = (N - 1) / 2;
  const controls = useRef<React.ComponentRef<typeof OrbitControls>>(null);
  const manualControlAt = useRef(0);
  const routeTiles = new Set<string>();
  let follow: UnitMove | undefined;
  for (const move of Object.values(moves)) {
    for (const point of move.path) routeTiles.add(point.join(','));
    if (move.player === 'Red' && (!follow || follow.start < move.start)) follow = move;
  }
  const SCALE = N / 10;

  // ── MapLibre camera sync ──────────────────────────────────────────────────
  // BASE_DIST/BASE_ZOOM map *unit-space* distance to MapLibre zoom. Since each
  // cell is always 15 real meters regardless of grid size, this ratio is
  // invariant — bigger grids just need the camera further out, and the log2
  // formula below naturally derives a lower zoom.
  const BASE_DIST = Math.sqrt(13 * 13 + 11.5 * 11.5); // ≈ 17.36 (10×10 reference)
  const BASE_ZOOM = 18;

  const previousView = useRef<{ bearing: number; pitch: number; zoom: number; x: number; z: number } | null>(null);
  const focus = useRef(new THREE.Vector3());

  useFrame(({ camera, size }, delta) => {
    const target = controls.current?.target;
    if (!target) return;
    // Keep the player's moving piece in view at close zoom. Translating both
    // camera and target preserves the current zoom and viewing angle.
    if (follow && follow.start > manualControlAt.current) {
      const pose = sampleMove(follow, performance.now());
      const screen = focus.current.set(pose.x, 0.3, pose.z).project(camera);
      const edge = Math.max(Math.abs(screen.x), Math.abs(screen.y));
      if (edge > 0.52) {
        const pan = (1 - 0.52 / edge) * (1 - Math.exp(-7 * delta)) * pose.weight;
        const shift = screen.set(pose.x - target.x, 0, pose.z - target.z).multiplyScalar(pan);
        target.add(shift);
        camera.position.add(shift);
        camera.updateMatrixWorld();
      }
    }
    if (!mapBackdropRef?.current) return;
    const dx = camera.position.x - target.x;
    const dy = camera.position.y - target.y;
    const dz = camera.position.z - target.z;

    const bearing = Math.atan2(-dx, dz) * (180 / Math.PI);
    const horiz   = Math.sqrt(dx * dx + dz * dz);
    const elev    = Math.atan2(dy, horiz) * (180 / Math.PI);
    const pitch   = Math.max(0, Math.min(60, 90 - elev));

    // Zoom: each time camera distance doubles, MapLibre zoom drops by 1.
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const zoom  = Math.max(10, Math.min(20, BASE_ZOOM - Math.log2(dist / BASE_DIST)));

    // Translate the raster center by the same fraction of the Mercator world.
    const worldPerCell = size.height * camera.projectionMatrix.elements[5] / (2 * dist * 512 * 2 ** zoom);
    const x = (target.x - center) * worldPerCell;
    const z = (target.z - center) * worldPerCell;
    const last = previousView.current;
    if (!last || Math.abs(x - last.x) > worldPerCell * 0.002 || Math.abs(z - last.z) > worldPerCell * 0.002 ||
        Math.abs(bearing - last.bearing) > 0.4 ||
        Math.abs(pitch - last.pitch) > 0.4 ||
        Math.abs(zoom - last.zoom) > 0.05) {
      previousView.current = { bearing, pitch, zoom, x, z };
      mapBackdropRef.current.setCamera(bearing, pitch, zoom, x, z);
    }
  });

  // ── Dying unit tracking ──────────────────────────────────────────────────
  const [dyingUnits, setDyingUnits] = useState<Map<string, DyingEntry>>(new Map);
  const prevUnitsRef = useRef(new Map<string, Omit<DyingEntry, 'startTime'>>());

  useEffect(() => {
    const passengers = new Set<string>();
    const snapshot = new Map<string, Omit<DyingEntry, 'startTime'>>();
    for (const row of grid) {
      for (const { unit, position: [gx, gy] } of row) {
        if (unit?.passenger) passengers.add(unit.passenger.id);
        if (unit) snapshot.set(unit.id, { unit, gx, gy });
      }
    }
    const newDying = new Map<string, DyingEntry>();
    prevUnitsRef.current.forEach((entry, id) => {
      if (!snapshot.has(id) && !passengers.has(id)) newDying.set(id, { ...entry, startTime: performance.now() });
    });
    if (newDying.size) setDyingUnits(prev => new Map([...newDying, ...prev]));
    prevUnitsRef.current = snapshot;
  }, [grid]);

  const removeDyingUnit = (id: string) => {
    setDyingUnits(prev => {
      const next = new Map(prev);
      next.delete(id);
      return next;
    });
  };

  return (
    <>
      <ambientLight intensity={0.65} />
      <directionalLight position={[8, 14, 8]} intensity={1.1} />
      <OrbitControls
        ref={controls}
        onStart={() => { manualControlAt.current = performance.now(); }}
        target={[center, 0, center]}
        minPolarAngle={0.3}
        maxPolarAngle={Math.PI / 2.1}
        minDistance={5 * SCALE}
        maxDistance={24 * SCALE}
      />

      {enemyRange && <EnemyRangeOverlay range={enemyRange} movement={movementRange} />}

      {grid.map(row =>
        row.map(tile => {
          const [tx, ty] = tile.position;
          const key = `${tx},${ty}`;
          const unit = tile.unit;
          const targetAction = targets.get(key)?.action;
          const isSel =
            !!selectedUnit &&
            selectedUnit.position[0] === tx &&
            selectedUnit.position[1] === ty;

          return (
            <Tile3D
              key={key}
              tile={tile}
              grid={grid}
              isSelected={isSel}
              isMovement={moveSet.has(key)}
              targetAction={targetAction}
              isHovered={hoveredTile === key}
              cooling={!!unit && unitCooldowns[unit.id] > now}
              move={unit ? moves[unit.id] : undefined}
              boardingMove={unit?.passenger ? moves[unit.passenger.id] : undefined}
              onRoute={routeTiles.has(key)}
              onClick={(e: ThreeEvent<MouseEvent>) => {
                e.stopPropagation();
                // A camera drag that ends on a target must not spend an order.
                if (e.delta <= 5) onTileClick(tx, ty, e.nativeEvent.clientX, e.nativeEvent.clientY);
              }}
              onPointerOver={(e: ThreeEvent<PointerEvent>) => {
                e.stopPropagation();
                setHoveredTile(key);
                if (unit && targetAction === 'attack') onPreview(unit.id);
                if (unit?.player === 'Blue' && e.pointerType === 'mouse') onEnemyHover?.(unit.id);
              }}
              onPointerOut={(e: ThreeEvent<PointerEvent>) => {
                e.stopPropagation();
                setHoveredTile(prev => prev === key ? null : prev);
                if (unit?.player === 'Blue') onEnemyHover?.(null);
              }}
            />
          );
        })
      )}

      {Object.entries(moves).map(([id, move]) =>
        (move.type === 'Tank' || move.type === 'Artillery' || move.type === 'Support Truck') && <MovementTrail key={id} move={move} />,
      )}

      {/* Dying unit animations */}
      {[...dyingUnits.values()].map(entry => (
        <DyingUnit key={entry.unit.id} entry={entry} onDone={removeDyingUnit} />
      ))}

      {/* Attack animations */}
      {attackEvent && (() => {
        const [ax, ay] = attackEvent.attackerPos;
        const [dx, dy] = attackEvent.defenderPos;
        const attackerTile = grid[ay]?.[ax];
        const defenderTile = grid[dy]?.[dx];
        if (!attackerTile || !defenderTile) return null;
        const ah = TERRAIN_HEIGHT[attackerTile.terrain.type];
        const dh = TERRAIN_HEIGHT[defenderTile.terrain.type];
        const ddx = dx - ax;
        const ddy = dy - ay;
        const shotDist = Math.sqrt(ddx * ddx + ddy * ddy);
        const travel = shotDist <= 1.5 ? PROJECTILE_DURATION * 0.55 : PROJECTILE_DURATION;
        return (
          <>
            {/* Initial attack projectile */}
            <Projectile
              key={attackEvent.timestamp}
              attackerPos={attackEvent.attackerPos}
              defenderPos={attackEvent.defenderPos}
              ah={ah}
              dh={dh}
              startTime={attackEvent.timestamp}
            />
            <ImpactFlash
              key={`flash-${attackEvent.timestamp}`}
              defenderPos={attackEvent.defenderPos}
              h={dh}
              startTime={attackEvent.timestamp}
              delay={travel - 30}
            />
            {/* Counter-attack projectile — fires after first ball lands */}
            {attackEvent.hasCounter && (
              <>
                <Projectile
                  key={`counter-${attackEvent.timestamp}`}
                  attackerPos={attackEvent.defenderPos}
                  defenderPos={attackEvent.attackerPos}
                  ah={dh}
                  dh={ah}
                  startTime={attackEvent.timestamp + travel}
                />
                <ImpactFlash
                  key={`counter-flash-${attackEvent.timestamp}`}
                  defenderPos={attackEvent.attackerPos}
                  h={ah}
                  startTime={attackEvent.timestamp + travel}
                  delay={travel - 30}
                />
              </>
            )}
          </>
        );
      })()}
    </>
  );
}

// ── Public component ───────────────────────────────────────────────────────

export interface GameBoard3DProps {
  moves?: ActiveMoves;
  grid: Tile[][];
  selectedUnit: Unit | null;
  movementRange: [number, number][];
  enemyRange: EnemyRange | null;
  onEnemyHover?: (unitId: string | null) => void;
  targets: ReadonlyMap<string, BoardTarget>;
  previewId?: string;
  onPreview: (unitId: string) => void;
  unitCooldowns: Record<string, number>;
  now: number;
  onTileClick: (x: number, y: number, screenX: number, screenY: number) => void;
  attackEvent: { attackerPos: [number, number]; defenderPos: [number, number]; timestamp: number; hasCounter: boolean } | null;
  /** Optional ref to the MapLibreBackdrop — enables bearing/pitch camera sync. */
  mapBackdropRef?: React.RefObject<MapLibreBackdropHandle | null>;
}

export default function GameBoard3D(props: GameBoard3DProps) {
  const gauges = useRef<GaugeAnchors>(new Map());
  const [hoveredTile, setHoveredTile] = useState<string | null>(null);

  if (!props.grid.length) return null;

  const overTarget = hoveredTile && props.targets.get(hoveredTile)?.action;
  const cursor = overTarget === 'attack' ? 'crosshair' : overTarget ? 'pointer' : undefined;
  const N = props.grid.length;
  const center = (N - 1) / 2;
  const scale = N / 10;
  const cameraPosition: [number, number, number] = [center, 13 * scale, center + 11.5 * scale];

  return (
    // position: absolute + inset: 0 overlays the canvas exactly over the
    // MapLibreBackdrop (also absolute inset-0). z-index: 1 keeps it on top.
    <div style={{ position: 'absolute', inset: 0, zIndex: 1, cursor }}>
      <Canvas
        key={N}
        camera={{ position: cameraPosition, fov: 42 }}
        onCreated={({ camera, size }) => {
          // Keep the near team's outer units in frame on portrait screens.
          const target = new THREE.Vector3(center, 0, center);
          const distance = camera.position.distanceTo(target);
          const nearDepth = center * (camera.position.z - center) / distance;
          const fit = nearDepth + center * camera.projectionMatrix.elements[5] * size.height / size.width;
          if (fit > distance) camera.position.sub(target).setLength(fit).add(target);
        }}
        gl={{ antialias: true, alpha: true, premultipliedAlpha: false }}
        style={{ background: 'transparent' }}
      >
        <SceneClear />
        <GridScene {...props} hoveredTile={hoveredTile} setHoveredTile={setHoveredTile} />
        <PositionGauges anchors={gauges} grid={props.grid} moves={props.moves} />
      </Canvas>
      <UnitGauges
        anchors={gauges}
        grid={props.grid}
        selectedUnit={props.selectedUnit}
        enemyRange={props.enemyRange}
        targets={props.targets}
        previewId={props.previewId}
        onPreview={props.onPreview}
        onTileClick={props.onTileClick}
        hoveredTile={hoveredTile}
        moves={props.moves}
        cooldowns={props.unitCooldowns}
        now={props.now}
      />
    </div>
  );
}
