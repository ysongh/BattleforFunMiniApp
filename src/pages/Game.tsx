import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Link, useLocation } from 'react-router-dom';
import type { AttackPreview, BoardTarget, UnitType, Player, City, Unit, Tile, TargetAction } from '../types/game';
import { computeAIAction } from '../lib/ai';
import { applyAttack, countPlayerUnits, previewAttack } from '../lib/combat';
import { GRID_SIZE, setGridSize, COOLDOWN_DURATION, AP_REGEN_INTERVAL, AI_ACTION_INTERVAL, MAX_AP, UNIT_COSTS, HEAL_AMOUNT, HEAL_RANGE } from '../lib/constants';
import { planMovement, generateInitialGrid, vacateTile, calculateAttackRange as calcAttackRange, enemyAttackRange, canActAfterMoving } from '../lib/grid';
import { createUnit } from '../lib/units';
import { boardingRoutes, boardInfantry, healTargets, healUnit, transportTargets, transportUnit } from '../lib/support';
import { useUnitMoves } from '../components/useUnitMoves';
import FactoryMenu from '../components/FactoryMenu';
import GameBoard3D from '../components/GameBoard3D';
import AttackPreviewPanel from '../components/AttackPreviewPanel';
import EnemyRangePanel from '../components/EnemyRangePanel';
import MinimapOverlay from '../components/MinimapOverlay';
import MapLibreBackdrop, { type MapLibreBackdropHandle } from '../components/MapLibreBackdrop';
import { fetchRealTerrain } from '../lib/realMap';
import type { TerrainType } from '../types/game';

const DEFAULT_MAP_CENTER: [number, number] = [-73.9712, 40.7831];
const BASE_MAP_ZOOM = 18; // zoom for a 10×10 grid — scales down for larger maps
import { playAttack, playCounterAttack, playImpact, playDestroyed, playSelect, playMove, playHeal, playCaptured, playVictory, playDefeat } from '../lib/sounds';
import {
  IconSword,
  IconShield,
  IconTarget,
  IconHelicopter,
  IconTruck,
  IconHeartPlus,
  IconUserPlus,
  IconUserMinus,
  IconPlayerTrackNext,
  IconRobot,
  IconBolt,
  IconArrowLeft,
  IconMapPin,
  IconRadar,
  IconMouse,
  IconVolume,
  IconVolumeOff,
} from '@tabler/icons-react';

// UI helper (returns JSX, so stays in component file)
const getUnitIcon = (type: UnitType) => {
  switch (type) {
    case 'Infantry': return <IconSword size={16} stroke={2.5} color="white" />;
    case 'Tank': return <IconShield size={16} stroke={2.5} color="white" />;
    case 'Artillery': return <IconTarget size={16} stroke={2.5} color="white" />;
    case 'Support Truck': return <IconTruck size={17} stroke={2.5} className="text-emerald-300" />;
    case 'Chopper': return <IconHelicopter size={16} stroke={2.5} color="white" />;
  }
};

const APMeter = ({ player, value }: { player: Player; value: number }) => {
  const isRed = player === 'Red';
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className={`flex items-center gap-1.5 text-xs font-bold ${isRed ? 'text-rose-300' : 'text-blue-300'}`}>
          <IconBolt size={13} aria-hidden="true" /> {player} AP
        </span>
        <span className="text-xs font-black tabular-nums text-white">{value}/{MAX_AP}</span>
      </div>
      <div
        className="h-1.5 overflow-hidden rounded-full bg-slate-800"
        role="progressbar"
        aria-label={`${player} action points`}
        aria-valuemin={0}
        aria-valuemax={MAX_AP}
        aria-valuenow={value}
      >
        <div
          className={`h-full rounded-full transition-[width] duration-300 ${
            isRed ? 'bg-gradient-to-r from-rose-600 to-rose-400' : 'bg-gradient-to-r from-blue-600 to-blue-400'
          }`}
          style={{ width: `${(value / MAX_AP) * 100}%` }}
        />
      </div>
    </div>
  );
};


function canProduce(tile?: Tile) {
  return tile?.terrain.isCity && (tile.terrain as City).owner === 'Red' && !tile.unit;
}

function capturableCity(tile?: Tile) {
  if (tile?.unit?.type !== 'Infantry' || !tile.terrain.isCity) return null;
  const city = tile.terrain as City;
  return city.owner !== tile.unit.player ? city : null;
}

function unitTargets(unit: Unit, grid: Tile[][]) {
  return unit.type === 'Support Truck' ? healTargets(unit, grid) : calcAttackRange(unit, grid);
}

const Game = () => {
  const location = useLocation();
  const lobbyState = location.state as {
    isAIEnabled?: boolean;
    aiDifficulty?: 'easy' | 'medium' | 'hard';
    battleLocation?: [number, number];
    mapSize?: 10 | 15 | 20;
  } | null;
  const MAP_CENTER: [number, number] = lobbyState?.battleLocation ?? DEFAULT_MAP_CENTER;
  const MAP_SIZE = lobbyState?.mapSize ?? 10;

  const [grid, setGrid] = useState<Tile[][]>([]);
  const { moves, animateMove, finishMove } = useUnitMoves();
  const [selection, setSelection] = useState<{
    unitId: string; x: number; y: number; justMoved: boolean; transport?: boolean; previewId?: string;
  } | null>(null);
  const [rangeView, setRangeView] = useState<{ mode: 'all' } | { mode: 'hover' | 'pinned'; id: string } | null>(null);
  const [gameStatus, setGameStatus] = useState<string>('Select a unit to act');
  const [resources, setResources] = useState<Record<Player, number>>({ Red: 1000, Blue: 1000 });

  // AP & Cooldown state
  const [actionPoints, setActionPoints] = useState<Record<Player, number>>({ Red: 5, Blue: 5 });
  const [unitCooldowns, setUnitCooldowns] = useState<Record<string, number>>({});
  const [now, setNow] = useState(Date.now());
  const [attackEvent, setAttackEvent] = useState<{ attackerPos: [number, number]; defenderPos: [number, number]; timestamp: number; hasCounter: boolean } | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [terrainLoading, setTerrainLoading] = useState(true);

  // Resolve the selected piece and legal destinations from the live board.
  // The AI can move targets or damage the acting unit during the player's order.
  const selectedTile = selection ? grid[selection.y]?.[selection.x] : undefined;
  const selectedUnit = selection && selectedTile?.unit?.id === selection.unitId ? selectedTile.unit : null;
  const justMoved = !!selectedUnit && !!selection?.justMoved;
  const traveling = !!selectedUnit && !!moves[selectedUnit.id];
  const captureCity = selectedUnit && !traveling ? capturableCity(selectedTile) : null;
  const supporting = selectedUnit?.type === 'Support Truck';
  const choosingTransport = supporting && !!selection?.transport;
  const passenger = selectedUnit?.passenger;
  const transportAction = passenger ? 'unload' : 'load';
  const transportTiles = supporting && !traveling ? transportTargets(selectedUnit, grid) : [];
  const movement = useMemo(
    () => selectedUnit && !justMoved && !choosingTransport ? planMovement(selectedUnit, grid) : undefined,
    [selectedUnit, justMoved, choosingTransport, grid],
  );
  const movementRange = useMemo(() => movement?.destinations ?? [], [movement]);
  const enemyRange = useMemo(() => rangeView
    ? enemyAttackRange(grid, rangeView.mode === 'all' ? undefined : rangeView.id)
    : null, [grid, rangeView]);
  const pinnedRange = rangeView !== null && rangeView.mode !== 'hover';
  const targets = new Map<string, BoardTarget>();
  const previews: AttackPreview[] = [];
  let canBoard = false;
  if (selectedUnit && !traveling) {
    if (selectedUnit.type === 'Infantry') {
      for (const truck of boardingRoutes(selectedUnit, grid, movement).keys()) {
        if (moves[truck.id]) continue;
        targets.set(truck.position.join(','), { action: 'board' });
        canBoard = true;
      }
    }
    const positions = choosingTransport ? transportTiles : unitTargets(selectedUnit, grid);
    for (const [x, y] of positions) {
      const key = `${x},${y}`;
      const defender = grid[y][x].unit;
      if (supporting) {
        targets.set(key, { action: choosingTransport ? transportAction : 'heal' });
      } else if (defender) {
        const preview = previewAttack(selectedUnit, defender, grid);
        targets.set(key, { action: 'attack', preview });
        previews.push(preview);
      }
    }
  }
  const activePreview = previews.find(p => p.defender.id === selection?.previewId) ?? previews[0];
  const showPreview = (previewId: string) => {
    setSelection(prev => prev && prev.previewId !== previewId ? { ...prev, previewId } : prev);
  };

  const [factoryMenu, setFactoryMenu] = useState<{
    x: number; y: number; screenX: number; screenY: number;
  } | null>(null);

  useEffect(() => {
    if (rangeView && !enemyRange) setRangeView(null);
  }, [rangeView, enemyRange]);

  useEffect(() => {
    if (!rangeView || factoryMenu) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setRangeView(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [rangeView, factoryMenu]);

  // The AI can occupy the factory while the player is comparing units.
  useEffect(() => {
    if (factoryMenu && !canProduce(grid[factoryMenu.y]?.[factoryMenu.x])) setFactoryMenu(null);
  }, [factoryMenu, grid]);

  // AI state
  const [isAIEnabled, setIsAIEnabled] = useState(lobbyState?.isAIEnabled ?? false);
  const [aiDifficulty, setAiDifficulty] = useState<'easy' | 'medium' | 'hard'>(lobbyState?.aiDifficulty ?? 'medium');

  // MapLibre backdrop — imperative ref so camera syncs without re-renders
  const mapBackdropRef = useRef<MapLibreBackdropHandle | null>(null);

  // Refs for use inside intervals (avoids stale closures)
  const gridRef = useRef<Tile[][]>([]);
  const apRef = useRef(actionPoints);
  const cooldownsRef = useRef(unitCooldowns);
  const aiDifficultyRef = useRef(aiDifficulty);
  const gameOverRef = useRef(false);
  const resourcesRef = useRef(resources);

  useEffect(() => { gridRef.current = grid; }, [grid]);
  useEffect(() => { apRef.current = actionPoints; }, [actionPoints]);
  useEffect(() => { cooldownsRef.current = unitCooldowns; }, [unitCooldowns]);
  useEffect(() => { aiDifficultyRef.current = aiDifficulty; }, [aiDifficulty]);
  useEffect(() => { resourcesRef.current = resources; }, [resources]);

  // Update clock every second for cooldown display
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);

  // AP regeneration: +1 AP at the configured interval
  useEffect(() => {
    const interval = setInterval(() => {
      if (gameOverRef.current) return;
      setActionPoints(prev => ({
        Red: Math.min(MAX_AP, prev.Red + 1),
        Blue: Math.min(MAX_AP, prev.Blue + 1),
      }));
    }, AP_REGEN_INTERVAL);
    return () => clearInterval(interval);
  }, []);

  // Initialize game — fetch real-world terrain first, then build the grid
  useEffect(() => {
    setGridSize(MAP_SIZE);
    let cancelled = false;
    (async () => {
      setTerrainLoading(true);
      const terrain: TerrainType[][] | null = await fetchRealTerrain(MAP_CENTER[0], MAP_CENTER[1], MAP_SIZE);
      if (!cancelled) {
        initializeGame(terrain ?? undefined);
        setTerrainLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [MAP_CENTER[0], MAP_CENTER[1], MAP_SIZE]);

  // AI action interval
  const tryAIAction = useCallback(() => {
    if (gameOverRef.current) return;

    const action = computeAIAction({
      grid: gridRef.current,
      actionPoints: apRef.current.Blue,
      cooldowns: cooldownsRef.current,
      difficulty: aiDifficultyRef.current,
      funds: resourcesRef.current.Blue,
    });

    if (!action) return;

    setActionPoints(prev => ({ ...prev, Blue: prev.Blue - 1 }));
    setUnitCooldowns(prev => ({ ...prev, [action.unit.id]: Date.now() + COOLDOWN_DURATION }));

    if (action.type === 'produce') {
      setGrid(action.newGrid);
      setResources(prev => ({ ...prev, Blue: prev.Blue - action.cost }));
      setGameStatus(`AI produced ${action.unitType} for $${action.cost}`);
      return;
    }

    if (action.type === 'heal') {
      animateMove(action.unit, action.path);
      setGrid(action.newGrid);
      setGameStatus(`AI healed ${action.target.type} +${action.amount} HP`);
      playHeal(isMuted);
      return;
    }

    if (action.type === 'load' || action.type === 'unload') {
      animateMove(action.unit, action.path);
      setGrid(action.newGrid);
      setGameStatus(action.type === 'load' ? 'AI picked up Infantry' : 'AI unloaded Infantry');
      playMove(isMuted);
      return;
    }

    if (action.type === 'attack') {
      const target = gridRef.current[action.targetY][action.targetX].unit;
      if (target) finishMove(target.id);
      const defenderAfter = action.newGrid[action.targetY][action.targetX].unit;

      const didCounter = action.counterDamage > 0;
      if (didCounter) {
        const [ax, ay] = action.unit.position;
        if (!action.newGrid[ay][ax].unit) {
          setTimeout(() => { playCounterAttack(isMuted); setTimeout(() => playDestroyed(isMuted), 300); }, 600);
          setGameStatus(`AI ${action.unit.type} attacked but was destroyed by counter-attack!`);
        } else {
          setTimeout(() => playCounterAttack(isMuted), 600);
          setGameStatus(`AI ${action.unit.type} attacked and took ${action.counterDamage} counter-damage!`);
        }
      } else {
        setGameStatus(!defenderAfter && target?.passenger
          ? 'Truck and passenger lost'
          : `AI ${action.unit.type} attacked!`);
      }

      setGrid(action.newGrid);
      playAttack(isMuted);
      setAttackEvent({ attackerPos: action.unit.position, defenderPos: [action.targetX, action.targetY], timestamp: performance.now(), hasCounter: didCounter });
      setTimeout(() => setAttackEvent(null), didCounter ? 1400 : 800);
      if (!defenderAfter) setTimeout(() => playDestroyed(isMuted), 450);
      else if (!didCounter) setTimeout(() => playImpact(isMuted), 450);
      // Check win conditions
      if (countPlayerUnits(action.newGrid, 'Red') === 0) {
        setGameStatus('Blue wins!');
        gameOverRef.current = true;
      }
      if (countPlayerUnits(action.newGrid, 'Blue') === 0) {
        setGameStatus('Red wins!');
        gameOverRef.current = true;
        playVictory(isMuted);
      }
    } else {
      animateMove(action.unit, action.path);
      setGrid(action.newGrid);
      setGameStatus(`AI ${action.unit.type} moved`);
    }
  }, [animateMove, finishMove, isMuted]);

  useEffect(() => {
    if (!isAIEnabled) return;
    const interval = setInterval(tryAIAction, AI_ACTION_INTERVAL);
    return () => clearInterval(interval);
  }, [isAIEnabled, tryAIAction]);

  /** Prefer open ground. On mostly water maps keep the nearest free tile as a fallback. */
  const findPassableTile = (grid: Tile[][], prefX: number, prefY: number): [number, number] => {
    let fallback: [number, number] | undefined;
    for (let r = 0; r <= 4; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) + Math.abs(dy) !== r) continue; // ring only
          const nx = prefX + dx;
          const ny = prefY + dy;
          if (nx < 0 || nx >= GRID_SIZE || ny < 0 || ny >= GRID_SIZE) continue;
          if (grid[ny][nx].unit) continue;
          const t = grid[ny][nx].terrain.type;
          if (t !== 'Mountain' && t !== 'Water') return [nx, ny];
          fallback ??= [nx, ny];
        }
      }
    }
    return fallback ?? [prefX, prefY];
  };

  const initializeGame = (terrainOverride?: TerrainType[][]) => {
    const initialGrid = generateInitialGrid(terrainOverride);

    for (let y = 0; y < GRID_SIZE; y++) {
      for (let x = 0; x < GRID_SIZE; x++) {
        if (initialGrid[y][x].terrain.type === 'City') {
          initialGrid[y][x].terrain = {
            ...initialGrid[y][x].terrain,
            owner: null,
            captureProgress: 0,
          } as City;
        }
      }
    }

    // Assign owned cities — if none exist in the start zones, create one on the
    // nearest passable tile so the factory mechanic always works.
    const ensureCity = (zone: 'top' | 'bottom', owner: Player) => {
      const yRange = zone === 'top' ? [0, 2] : [GRID_SIZE - 3, GRID_SIZE - 1];
      for (let y = yRange[0]; y <= yRange[1]; y++)
        for (let x = 0; x < GRID_SIZE; x++)
          if (initialGrid[y][x].terrain.type === 'City') {
            (initialGrid[y][x].terrain as City).owner = owner;
            return;
          }
      // No city found — convert first passable tile in zone
      const [cx, cy] = findPassableTile(initialGrid, 2, zone === 'top' ? 1 : GRID_SIZE - 2);
      initialGrid[cy][cx].terrain = { type: 'City', defenseBonus: 20, movementCost: 1, isCity: true, owner, captureProgress: 0 } as City;
    };
    ensureCity('top', 'Red');
    ensureCity('bottom', 'Blue');

    // Place units on passable tiles near their preferred start positions
    const place = (type: UnitType, prefX: number, prefY: number, player: Player) => {
      const [x, y] = findPassableTile(initialGrid, prefX, prefY);
      initialGrid[y][x].unit = createUnit(type, [x, y], player);
    };

    place('Infantry',  2, 1, 'Red');
    place('Tank',      1, 2, 'Red');
    place('Artillery', 2, 3, 'Red');
    place('Infantry',  4, 1, 'Red');
    place('Infantry',  5, 2, 'Red');

    place('Infantry',  GRID_SIZE - 3, GRID_SIZE - 2, 'Blue');
    place('Tank',      GRID_SIZE - 2, GRID_SIZE - 3, 'Blue');
    place('Artillery', GRID_SIZE - 3, GRID_SIZE - 4, 'Blue');
    place('Infantry',  GRID_SIZE - 5, GRID_SIZE - 2, 'Blue');
    place('Infantry',  GRID_SIZE - 6, GRID_SIZE - 3, 'Blue');

    place('Support Truck', 3, 2, 'Red');
    place('Support Truck', GRID_SIZE - 4, GRID_SIZE - 3, 'Blue');

    setGrid(initialGrid);
    gameOverRef.current = false;
  };

  // --- Cooldown helpers ---

  const isUnitOnCooldown = (unitId: string): boolean => {
    const cd = unitCooldowns[unitId];
    return cd !== undefined && now < cd;
  };

  const getCooldownRemaining = (unitId: string): number => {
    const cd = unitCooldowns[unitId];
    if (!cd || now >= cd) return 0;
    return Math.ceil((cd - now) / 1000);
  };


  // --- Selection & interaction ---

  const handleUnitSelect = (x: number, y: number) => {
    const unit = grid[y][x].unit;

    if (!unit || justMoved) return;

    if (unit.player !== 'Red') {
      setGameStatus('You can only control Red units');
      return;
    }

    if (isUnitOnCooldown(unit.id)) {
      setGameStatus(`Cooldown: ${getCooldownRemaining(unit.id)}s remaining`);
      return;
    }

    if (actionPoints.Red <= 0) {
      setGameStatus('No AP! Wait for regeneration');
      return;
    }

    if (rangeView?.mode === 'hover') setRangeView(null);
    setSelection({ unitId: unit.id, x, y, justMoved: false });
    playSelect(isMuted);
    if (unit.type === 'Support Truck') {
      if (unit.passenger && moves[unit.passenger.id]) finishMove(unit.passenger.id);
      if (unit.passenger) setGameStatus(`Infantry aboard · ${unit.passenger.health} HP`);
      else if (healTargets(unit, grid).length) setGameStatus('Tap a green ally to heal');
      else setGameStatus(transportTargets(unit, grid).length ? 'Infantry ready to board' : 'Move beside Infantry or a hurt ally');
    } else {
      setGameStatus(unit.type === 'Artillery' ? 'Artillery can move or attack' : `${unit.type} selected`);
    }
  };

  const handleTileClick = (x: number, y: number, screenX = window.innerWidth / 2, screenY = window.innerHeight / 2) => {
    if (traveling || gameOverRef.current || factoryMenu) return;

    const clicked = grid[y][x].unit;
    const target = targets.get(`${x},${y}`);
    // An attack badge or model always keeps its existing one-tap order.
    if (clicked?.player === 'Blue' && !target && !choosingTransport) {
      const same = rangeView?.mode === 'pinned' && rangeView.id === clicked.id;
      setRangeView(same ? null : { mode: 'pinned', id: clicked.id });
      return;
    }

    if (!selectedUnit) {
      if (!clicked && rangeView?.mode !== 'all') setRangeView(null);
      if (canProduce(grid[y][x])) {
        setFactoryMenu({ x, y, screenX, screenY });
        return;
      }

      if (grid[y][x].unit?.player === 'Red') {
        handleUnitSelect(x, y);
      }
      return;
    }

    // Truck orders take priority over moves onto empty drop tiles.
    const action = target?.action;
    if (choosingTransport) {
      if (action === 'load' || action === 'unload') handleSupport(selectedUnit, x, y, action);
      return;
    }

    if (movementRange.some(([mx, my]) => mx === x && my === y)) {
      moveUnit(selectedUnit, x, y);
      return;
    }

    // A tap on a marked ally issues the order before switching selection.
    if (action === 'heal' || action === 'board') {
      handleSupport(selectedUnit, x, y, action);
      return;
    }
    if (target?.action === 'attack') {
      attackUnit(target.preview);
      return;
    }

    if (selectedUnit.type === 'Infantry' && clicked?.type === 'Support Truck' && clicked.player === selectedUnit.player) {
      if (!justMoved) handleUnitSelect(x, y);
      setGameStatus(clicked.passenger ? 'Truck full · Unload first' : moves[clicked.id] ? 'Truck still moving' : 'Truck out of reach');
      return;
    }

    // Keep the paid move active until a follow-up or Wait.
    if (justMoved) return;
    if (clicked?.player === 'Red' && clicked.id !== selectedUnit.id) {
      handleUnitSelect(x, y);
      return;
    }

    setSelection(null);
    setGameStatus('Select a unit to act');
  };

  // --- Movement ---

  const moveUnit = (unit: Unit, x: number, y: number) => {
    if (actionPoints.Red <= 0) {
      setGameStatus('No AP!');
      return;
    }

    const [oldX, oldY] = unit.position;
    const current = grid[oldY][oldX].unit;
    const path = planMovement(unit, grid).pathTo(x, y);
    // Blue may have moved or acted since the range was highlighted.
    if (current?.id !== unit.id || !path.length) {
      setSelection(null);
      setGameStatus('Route unavailable. Select a unit again.');
      return;
    }

    playMove(isMuted);
    animateMove(current, path);
    const updatedGrid = grid.map(row => row.slice());
    updatedGrid[oldY][oldX] = vacateTile(grid[oldY][oldX]);

    const updatedUnit = { ...current, position: [x, y] as [number, number] };
    updatedGrid[y][x] = { ...grid[y][x], unit: updatedUnit };

    setGrid(updatedGrid);
    setActionPoints(prev => ({ ...prev, Red: prev.Red - 1 }));
    setGameStatus(unit.type === 'Artillery' ? 'Artillery moved · Recharging' : `${unit.type} moved`);

    const canFollowUp = canActAfterMoving(unit) && unitTargets(updatedUnit, updatedGrid).length > 0;
    const canTransport = boardingRoutes(updatedUnit, updatedGrid).size > 0 || transportTargets(updatedUnit, updatedGrid).length > 0;
    if (canFollowUp || canTransport || capturableCity(updatedGrid[y][x])) {
      setSelection({ unitId: unit.id, x, y, justMoved: true });
      return;
    }

    setSelection(null);
    // No actions available — start cooldown
    setUnitCooldowns(prev => ({ ...prev, [unit.id]: Date.now() + COOLDOWN_DURATION }));
  };

  const handleSupport = (unit: Unit, x: number, y: number, action: Exclude<TargetAction, 'attack'>) => {
    if (!justMoved && actionPoints.Red <= 0) return;
    const result = action === 'board' ? boardInfantry(unit, grid, x, y, justMoved)
      : action === 'heal' ? healUnit(unit, grid, x, y) : transportUnit(unit, grid, x, y);
    if (!result) {
      setGameStatus('Target unavailable');
      return;
    }

    setGrid(result.newGrid);
    if (!justMoved) setActionPoints(prev => ({ ...prev, Red: prev.Red - 1 }));
    setUnitCooldowns(prev => ({ ...prev, [unit.id]: Date.now() + COOLDOWN_DURATION }));
    setSelection(null);
    if ('amount' in result) {
      setGameStatus(`${result.target.type} healed +${result.amount} HP`);
      playHeal(isMuted);
    } else {
      if (result.type === 'board') animateMove(unit, result.path);
      else if (result.type === 'load') finishMove(result.passenger.id);
      setGameStatus(`Infantry ${result.type === 'unload' ? 'unloaded' : 'aboard'} · ${result.passenger.health} HP`);
      playMove(isMuted);
    }
  };

  // --- Capture ---

  const handleCapture = () => {
    if (!selectedUnit || !captureCity) return;
    const unit = selectedUnit;
    const [x, y] = unit.position;

    if (actionPoints.Red <= 0) {
      setGameStatus('No AP to capture! Wait for regeneration');
      return;
    }

    const updatedGrid = [...grid];
    const city = { ...captureCity };

    // Reset progress if switching ownership
    if (city.owner && city.owner !== unit.player) {
      city.captureProgress = 0;
    }

    const captureAmount = Math.floor(unit.health / 10);
    city.captureProgress += captureAmount;

    if (city.captureProgress >= 20) {
      city.owner = unit.player;
      city.captureProgress = 0;
      setResources(prev => ({ ...prev, [unit.player]: prev[unit.player] + 1000 }));
      playCaptured(isMuted);
      setGameStatus(`${unit.player} captured a city! +$1000`);
    } else {
      setGameStatus(`Capturing: ${city.captureProgress}/20`);
    }

    updatedGrid[y] = grid[y].slice();
    updatedGrid[y][x] = { ...grid[y][x], terrain: city };
    setGrid(updatedGrid);
    setActionPoints(prev => ({ ...prev, Red: prev.Red - 1 }));
    setUnitCooldowns(prev => ({ ...prev, [unit.id]: Date.now() + COOLDOWN_DURATION }));
    setSelection(null);
  };

  // --- Factory: buy units on owned cities ---

  const handleBuyUnit = (unitType: UnitType) => {
    if (!factoryMenu || gameOverRef.current) return;
    const { x, y } = factoryMenu;
    if (!canProduce(grid[y]?.[x])) return;
    const cost = UNIT_COSTS[unitType];

    if (resources.Red < cost) {
      setGameStatus(`Not enough funds! Need $${cost}`);
      return;
    }

    if (actionPoints.Red <= 0) {
      setGameStatus('No AP to produce unit!');
      return;
    }

    const updatedGrid = [...grid];
    const newUnit = createUnit(unitType, [x, y], 'Red');
    updatedGrid[y] = grid[y].slice();
    updatedGrid[y][x] = { ...grid[y][x], unit: newUnit };

    setGrid(updatedGrid);
    setResources(prev => ({ ...prev, Red: prev.Red - cost }));
    setActionPoints(prev => ({ ...prev, Red: prev.Red - 1 }));
    setUnitCooldowns(prev => ({ ...prev, [newUnit.id]: Date.now() + COOLDOWN_DURATION }));
    setFactoryMenu(null);
    setGameStatus(`Produced ${unitType} for $${cost}`);
  };

  const handleWait = () => {
    if (!selectedUnit || traveling) return;
    if (justMoved) {
      setUnitCooldowns(prev => ({ ...prev, [selectedUnit.id]: Date.now() + COOLDOWN_DURATION }));
      setGameStatus(`${selectedUnit.type} is waiting`);
    } else {
      setGameStatus('Select a unit to act');
    }
    setSelection(null);
  };

  // A follow-up attack uses the AP already spent on movement.
  const attackUnit = (preview: AttackPreview) => {
    if (!justMoved && actionPoints.Red <= 0) {
      setGameStatus('No AP!');
      return;
    }

    const { attacker, defender, damage, counterDamage, defenderHP, attackerHP } = preview;
    const updatedGrid = applyAttack(grid, preview);
    const didCounter = counterDamage > 0;
    finishMove(defender.id);
    playAttack(isMuted);
    if (defenderHP <= 0) {
      setTimeout(() => playDestroyed(isMuted), 450);
      setGameStatus(defender.passenger ? 'Enemy truck and passenger lost' : `${defender.type} destroyed!`);
    } else {
      setTimeout(() => playImpact(isMuted), 450);
      if (didCounter) {
        if (attackerHP <= 0) {
          setTimeout(() => { playCounterAttack(isMuted); setTimeout(() => playDestroyed(isMuted), 300); }, 600);
          setGameStatus(`${defender.type} took ${damage} dmg and counter-attacked, destroying ${attacker.type}!`);
        } else {
          setTimeout(() => playCounterAttack(isMuted), 600);
          setGameStatus(`${defender.type} took ${damage} dmg and counter-attacked for ${counterDamage}!`);
        }
      } else {
        setGameStatus(`${defender.type} took ${damage} damage!`);
      }
    }

    setAttackEvent({ attackerPos: attacker.position, defenderPos: defender.position, timestamp: performance.now(), hasCounter: didCounter });
    setTimeout(() => setAttackEvent(null), didCounter ? 1400 : 800);
    setGrid(updatedGrid);
    if (!justMoved) setActionPoints(prev => ({ ...prev, Red: prev.Red - 1 }));
    setUnitCooldowns(prev => ({ ...prev, [attacker.id]: Date.now() + COOLDOWN_DURATION }));
    setSelection(null);

    // Check win conditions
    if (countPlayerUnits(updatedGrid, 'Blue') === 0) {
      setGameStatus('Red wins!');
      gameOverRef.current = true;
      playVictory(isMuted);
    }
    if (countPlayerUnits(updatedGrid, 'Red') === 0) {
      setGameStatus('Blue wins!');
      gameOverRef.current = true;
      playDefeat(isMuted);
    }
  };

  // --- Viewport & navigation ---

  const findRedUnits = (): [number, number][] => {
    const units: [number, number][] = [];
    for (let y = 0; y < GRID_SIZE; y++)
      for (let x = 0; x < GRID_SIZE; x++)
        if (grid[y]?.[x]?.unit?.player === 'Red') units.push([x, y]);
    return units;
  };

  const cycleToNextUnit = () => {
    if (justMoved || factoryMenu) return;
    const units = findRedUnits().filter(([x, y]) => {
      const unit = grid[y]?.[x]?.unit;
      return unit ? !isUnitOnCooldown(unit.id) : false;
    });
    if (units.length === 0) return;

    let nextIndex = 0;
    if (selectedUnit) {
      const [sx, sy] = selectedUnit.position;
      const curIdx = units.findIndex(([x, y]) => x === sx && y === sy);
      if (curIdx !== -1) nextIndex = (curIdx + 1) % units.length;
    }

    const [x, y] = units[nextIndex];
    handleUnitSelect(x, y);
  };

  // --- Render ---

  const redUnitCount = countPlayerUnits(grid, 'Red');
  const blueUnitCount = countPlayerUnits(grid, 'Blue');
  const intelUnit = selectedUnit ?? enemyRange?.source;
  const intelCooldown = intelUnit ? getCooldownRemaining(intelUnit.id) : 0;
  const winner: Player | null = gameStatus === 'Red wins!' ? 'Red' : gameStatus === 'Blue wins!' ? 'Blue' : null;

  return (
    <div className="tactical-grid flex h-screen h-[100dvh] flex-col overflow-hidden text-slate-100">
      {/* Header */}
      <header className="z-50 flex shrink-0 items-center justify-between border-b border-slate-800/80 bg-[#070b12]/90 px-3 py-2.5 shadow-xl backdrop-blur-xl sm:px-4">
        <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
          <Link
            to="/"
            className="focus-ring flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-700/70 bg-slate-900/80 px-2.5 text-xs font-bold text-slate-300 transition hover:border-slate-600 hover:text-white"
            aria-label="Return to mission setup"
          >
            <IconArrowLeft size={15} aria-hidden="true" />
            <span className="hidden sm:inline">Lobby</span>
          </Link>

          <div className="h-7 w-px bg-slate-800" />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="truncate text-sm font-black tracking-tight text-white sm:text-base">Battle for Fun</h1>
              <span className="hidden rounded border border-rose-400/25 bg-rose-400/10 px-1.5 py-0.5 text-[8px] font-black uppercase tracking-[0.14em] text-rose-300 sm:inline">
                Live
              </span>
            </div>
            <p className="mt-0.5 hidden items-center gap-1 text-[10px] text-slate-500 md:flex">
              <IconMapPin size={11} aria-hidden="true" />
              {MAP_CENTER[1].toFixed(3)}, {MAP_CENTER[0].toFixed(3)} · {MAP_SIZE}×{MAP_SIZE} sector
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            className="focus-ring flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-700/70 bg-slate-900/80 px-2.5 text-slate-200 transition hover:border-orange-300/70 aria-pressed:border-orange-300/70 aria-pressed:bg-orange-400/20 aria-pressed:text-orange-200"
            aria-label="Enemy range"
            aria-pressed={pinnedRange}
            title={pinnedRange ? 'Hide enemy range (Esc)' : 'Show enemy attack ranges including possible moves'}
            onClick={() => setRangeView(pinnedRange ? null : { mode: 'all' })}
            disabled={!!winner || terrainLoading}
          >
            <IconRadar size={17} className="text-orange-300" aria-hidden="true" />
            <span className="text-xs font-bold max-[365px]:capitalize"><span className="max-[365px]:hidden">Enemy </span>range</span>
          </button>
          <button
            type="button"
            onClick={() => setIsMuted(m => !m)}
            className="focus-ring flex min-h-9 items-center gap-2 rounded-lg border border-slate-700/70 bg-slate-900/80 px-2.5 text-xs font-bold text-slate-300 transition hover:border-slate-600 hover:text-white"
            title={isMuted ? 'Unmute' : 'Mute'}
            aria-label={isMuted ? 'Unmute game audio' : 'Mute game audio'}
          >
            {isMuted ? <IconVolumeOff size={16} aria-hidden="true" /> : <IconVolume size={16} aria-hidden="true" />}
            <span className="hidden sm:inline">{isMuted ? 'Muted' : 'Sound on'}</span>
          </button>
        </div>
      </header>

      {/* Main layout: sidebar + board + sidebar on desktop */}
      <div className="thin-scrollbar flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto p-2 sm:gap-3 sm:p-3 lg:flex-row lg:overflow-hidden">

        {/* Left sidebar — status, AP, controls */}
        <aside className="order-2 grid shrink-0 gap-2.5 sm:grid-cols-2 lg:order-1 lg:flex lg:w-64 lg:flex-col lg:overflow-y-auto xl:w-72">
          {/* Status & resources */}
          <section className="hud-panel rounded-xl p-3.5" aria-labelledby="battle-status-heading">
            <div className="mb-3 flex items-center justify-between gap-3">
              <p id="battle-status-heading" className="hud-label">Battle status</p>
              <span className="flex items-center gap-1.5 text-[9px] font-black uppercase tracking-wider text-emerald-300">
                <span className="radar-pulse h-1.5 w-1.5 rounded-full bg-emerald-400" /> Live
              </span>
            </div>
            <p className="min-h-10 text-sm font-semibold leading-5 text-slate-100" aria-live="polite">
              {gameStatus}
            </p>

            <div className="mt-3 grid grid-cols-2 gap-2">
              <div className="rounded-lg border border-rose-400/20 bg-rose-400/[0.07] p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-black uppercase tracking-wider text-rose-300">Red · You</span>
                  <span className="text-[10px] font-bold text-slate-500">{redUnitCount} units</span>
                </div>
                <p className="mt-1 text-lg font-black tabular-nums text-white">${resources.Red.toLocaleString()}</p>
              </div>
              <div className="rounded-lg border border-blue-400/20 bg-blue-400/[0.07] p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-black uppercase tracking-wider text-blue-300">Blue · AI</span>
                  <span className="text-[10px] font-bold text-slate-500">{blueUnitCount} units</span>
                </div>
                <p className="mt-1 text-lg font-black tabular-nums text-white">${resources.Blue.toLocaleString()}</p>
              </div>
            </div>

            <div className="mt-4 space-y-3">
              <APMeter player="Red" value={actionPoints.Red} />
              <APMeter player="Blue" value={actionPoints.Blue} />
            </div>

            <button
              type="button"
              className="focus-ring mt-4 flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-cyan-400 px-3 text-xs font-black text-cyan-950 transition hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-40"
              onClick={cycleToNextUnit}
              disabled={justMoved || !!factoryMenu || actionPoints.Red <= 0 || redUnitCount === 0}
            >
              <IconPlayerTrackNext size={15} aria-hidden="true" /> Cycle to next unit
            </button>
          </section>

          {/* AI Controls */}
          <section className="hud-panel rounded-xl p-3.5" aria-labelledby="ai-control-heading">
            <div className="mb-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="grid h-8 w-8 place-items-center rounded-lg border border-blue-400/20 bg-blue-400/10 text-blue-300">
                  <IconRobot size={17} aria-hidden="true" />
                </span>
                <div>
                  <p id="ai-control-heading" className="text-xs font-black text-white">AI commander</p>
                  <p className="mt-0.5 text-[10px] text-slate-500">Blue forces automation</p>
                </div>
              </div>
              <button
                type="button"
                className={`focus-ring min-h-8 rounded-lg border px-2.5 text-[10px] font-black uppercase tracking-wider transition ${
                  isAIEnabled
                    ? 'border-blue-400/40 bg-blue-400/15 text-blue-200'
                    : 'border-slate-700 bg-slate-900 text-slate-500'
                }`}
                onClick={() => setIsAIEnabled(v => !v)}
                aria-pressed={isAIEnabled}
              >
                {isAIEnabled ? 'ON' : 'OFF'}
              </button>
            </div>
            {isAIEnabled && (
              <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="AI difficulty">
                {(['easy', 'medium', 'hard'] as const).map(level => (
                  <button
                    key={level}
                    type="button"
                    role="radio"
                    aria-checked={aiDifficulty === level}
                    className={`focus-ring min-h-9 rounded-lg border px-2 text-[10px] font-bold capitalize transition ${
                      aiDifficulty === level
                        ? 'border-blue-400/50 bg-blue-400/15 text-blue-200'
                        : 'border-slate-700/70 bg-slate-950/40 text-slate-400 hover:border-slate-600'
                    }`}
                    onClick={() => setAiDifficulty(level)}
                  >
                    {level}
                  </button>
                ))}
              </div>
            )}
            <p className="mt-3 border-t border-slate-700/60 pt-3 text-[10px] leading-4 text-slate-500">
              Blue evaluates the board every {AI_ACTION_INTERVAL / 1000} seconds while active.
            </p>
          </section>
        </aside>

        {/* Center — 3D board (fills remaining space) */}
        <section
          className="relative order-1 h-[58dvh] min-h-[420px] shrink-0 overflow-hidden rounded-xl border border-slate-600/45 bg-slate-900 shadow-[0_24px_60px_rgba(0,0,0,0.38)] lg:order-2 lg:h-full lg:min-h-0 lg:min-w-0 lg:flex-1 lg:shrink"
          aria-label="Interactive 3D battlefield"
        >
          {/* Real-world map backdrop */}
          <MapLibreBackdrop ref={mapBackdropRef} center={MAP_CENTER} zoom={BASE_MAP_ZOOM - Math.log2(MAP_SIZE / 10)} />

          {/* Loading overlay while terrain data is fetched */}
          {terrainLoading && (
            <div
              className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-slate-950/85 text-white backdrop-blur-sm"
              role="status"
              aria-live="polite"
            >
              <div className="h-9 w-9 animate-spin rounded-full border-2 border-cyan-300/20 border-t-cyan-300" />
              <div className="text-center">
                <p className="text-sm font-bold tracking-wide">Loading battlefield terrain…</p>
                <p className="mt-1 text-[10px] uppercase tracking-[0.16em] text-slate-500">Scanning real-world data</p>
              </div>
            </div>
          )}

          <GameBoard3D
            moves={moves}
            grid={grid}
            selectedUnit={selectedUnit}
            movementRange={movementRange}
            enemyRange={enemyRange}
            onEnemyHover={selectedUnit || pinnedRange || factoryMenu || winner ? undefined : id => {
              setRangeView(prev => prev && prev.mode !== 'hover' ? prev : id ? { mode: 'hover', id } : null);
            }}
            targets={targets}
            previewId={activePreview?.defender.id}
            onPreview={showPreview}
            unitCooldowns={unitCooldowns}
            now={now}
            onTileClick={handleTileClick}
            attackEvent={attackEvent}
            mapBackdropRef={mapBackdropRef}
          />

          {activePreview && (
            <AttackPreviewPanel previews={previews} active={activePreview} onPreview={showPreview} />
          )}
          <div className="@container pointer-events-none absolute inset-x-3 top-3 z-20 flex items-start justify-between gap-2">
            {!activePreview && (
              <div className={`min-w-0 max-w-sm rounded-lg border border-white/15 bg-slate-950/78 px-3 py-2 shadow-xl backdrop-blur-md ${enemyRange ? '@max-[400px]:hidden' : ''}`}>
                <p className="text-[8px] font-black uppercase tracking-[0.16em] text-cyan-300">Command feed</p>
                <p className="mt-0.5 text-xs font-bold text-white">
                  {choosingTransport ? (passenger ? 'Choose a drop-off tile' : 'Choose Infantry to board') : gameStatus}
                </p>
              </div>
            )}
            {enemyRange ? (
              <div className={`ml-auto shrink-0 ${activePreview ? '@max-[540px]:hidden' : ''}`}>
                <EnemyRangePanel
                  range={enemyRange}
                  cooldown={enemyRange.source ? getCooldownRemaining(enemyRange.source.id) : 0}
                  hovering={rangeView?.mode === 'hover'}
                  onShowAll={() => setRangeView({ mode: 'all' })}
                  onClose={() => setRangeView(null)}
                />
              </div>
            ) : (
              <div className="ml-auto hidden shrink-0 items-center gap-2 rounded-lg border border-white/15 bg-slate-950/78 px-3 py-2 text-[10px] font-bold text-slate-200 shadow-xl backdrop-blur-md sm:flex">
                <IconMapPin size={13} className="text-cyan-300" aria-hidden="true" />
                {MAP_SIZE}×{MAP_SIZE} GRID
              </div>
            )}
          </div>

          <MinimapOverlay grid={grid} moves={moves} />

          {/* Keep the battlefield interactive while choosing an order. */}
          {selectedUnit && !traveling && (justMoved || captureCity || targets.size > 0 || transportTiles.length > 0 || choosingTransport || passenger) && (
            <section
              aria-labelledby="action-menu-heading"
              className="absolute bottom-3 right-3 z-20 max-w-[calc(100%-9rem)] rounded-xl border border-white/15 bg-slate-950/90 p-2 shadow-xl backdrop-blur-md sm:left-3 sm:right-auto sm:max-w-[calc(100%-12rem)]"
            >
              <p id="action-menu-heading" className="flex items-center gap-1.5 px-1 pb-2 text-xs font-bold text-white">
                {choosingTransport ? (
                  <span className="text-violet-200">
                    {!transportTiles.length ? 'No targets available' : passenger ? 'Tap a purple tile to unload' : 'Tap purple Infantry to board'}
                  </span>
                ) : supporting && targets.size > 0 ? (
                  <>
                    <IconHeartPlus size={15} className="shrink-0 text-emerald-300" aria-hidden="true" />
                    Tap a green ally to heal
                  </>
                ) : supporting && passenger ? (
                  <span className="text-violet-200">{transportTiles.length ? `Infantry aboard · ${passenger.health} HP` : 'No open land nearby'}</span>
                ) : supporting && transportTiles.length > 0 ? (
                  <span className="text-violet-200">Infantry ready to board</span>
                ) : canBoard ? (
                  <span className="flex items-center gap-1.5 text-violet-200">
                    <IconUserPlus size={15} className="shrink-0" aria-hidden="true" />
                    {previews.length ? 'Purple to board · Red to attack' : 'Tap a purple truck to board'}
                  </span>
                ) : previews.length > 0 ? (
                  <>
                    <IconTarget size={15} className="shrink-0 text-rose-400" aria-hidden="true" />
                    {justMoved ? 'Tap a red target to attack' : 'Move or tap a red target'}
                  </>
                ) : captureCity ? (
                  <span className="text-amber-200">Capture {captureCity.captureProgress}/20 (+{Math.floor(selectedUnit.health / 10)})</span>
                ) : 'No targets in range'}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {supporting && (transportTiles.length > 0 || choosingTransport) && (
                  <button
                    type="button"
                    className="focus-ring flex min-h-10 flex-1 items-center justify-center gap-1 rounded-lg bg-violet-300 px-2 text-xs font-black text-violet-950 hover:bg-violet-200"
                    onClick={() => setSelection(prev => prev && { ...prev, transport: !prev.transport })}
                  >
                    {choosingTransport ? <IconArrowLeft size={15} aria-hidden="true" />
                      : passenger ? <IconUserMinus size={15} aria-hidden="true" /> : <IconUserPlus size={15} aria-hidden="true" />}
                    {choosingTransport ? 'Back' : passenger ? 'Unload' : 'Load'}
                  </button>
                )}
                {captureCity && (
                  <button
                    type="button"
                    className="focus-ring min-h-10 flex-1 whitespace-nowrap rounded-lg bg-amber-400 px-2 text-xs font-black text-amber-950 transition hover:bg-amber-300 disabled:opacity-40"
                    onClick={handleCapture}
                    disabled={actionPoints.Red <= 0}
                  >
                    Capture · 1 AP
                  </button>
                )}
                <button
                  type="button"
                  className="focus-ring min-h-10 flex-1 rounded-lg border border-slate-600 bg-slate-800 px-3 text-xs font-bold text-slate-100 transition hover:bg-slate-700"
                  onClick={handleWait}
                >
                  {justMoved ? 'Wait' : 'Cancel'}
                </button>
              </div>
            </section>
          )}

          {winner && (
            <div className="absolute inset-0 z-40 grid place-items-center bg-slate-950/78 p-5 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="mission-result-heading">
              <div className={`hud-panel w-full max-w-sm rounded-2xl border-t-2 p-6 text-center ${winner === 'Red' ? 'border-t-emerald-400' : 'border-t-rose-400'}`}>
                <div className={`mx-auto grid h-14 w-14 place-items-center rounded-2xl ${winner === 'Red' ? 'bg-emerald-400/15 text-emerald-300' : 'bg-rose-400/15 text-rose-300'}`}>
                  <IconShield size={28} stroke={2} aria-hidden="true" />
                </div>
                <p className="hud-label mt-5">Mission complete</p>
                <h2 id="mission-result-heading" className="mt-2 text-2xl font-black text-white">
                  {winner === 'Red' ? 'Victory secured' : 'Mission failed'}
                </h2>
                <p className="mt-2 text-sm leading-6 text-slate-400">
                  {winner === 'Red' ? 'Blue forces have been eliminated from the sector.' : 'Red forces have been eliminated from the sector.'}
                </p>
                <Link
                  to="/"
                  className="focus-ring mt-5 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-cyan-400 px-4 text-sm font-black text-cyan-950 transition hover:bg-cyan-300"
                >
                  <IconArrowLeft size={16} aria-hidden="true" /> Return to command
                </Link>
              </div>
            </div>
          )}
        </section>

        {/* Right sidebar — camera hints + how to play */}
        <aside className="order-3 grid shrink-0 gap-2.5 sm:grid-cols-2 lg:flex lg:w-56 lg:flex-col lg:overflow-y-auto xl:w-64">
          <section className="hud-panel rounded-xl p-3.5" aria-labelledby="unit-intel-heading">
            <div className="mb-3 flex items-center justify-between gap-3">
              <p id="unit-intel-heading" className="hud-label">Unit intel</p>
              {intelUnit && <span className="text-[9px] font-black uppercase tracking-wider text-cyan-300">{intelUnit.player === 'Blue' ? 'Enemy' : 'Selected'}</span>}
            </div>

            {intelUnit ? (
              <div>
                <div className="flex items-center gap-3">
                  <span className={`grid h-10 w-10 place-items-center rounded-xl border ${intelUnit.player === 'Blue' ? 'border-blue-400/25 bg-blue-400/10' : 'border-rose-400/25 bg-rose-400/10'}`}>
                    {getUnitIcon(intelUnit.type)}
                  </span>
                  <div className="min-w-0">
                    <p className="font-black text-white">{intelUnit.type}</p>
                    <p className="mt-0.5 text-[10px] text-slate-500">
                      Grid {intelUnit.position[0] + 1}, {intelUnit.position[1] + 1}
                    </p>
                  </div>
                </div>

                <div className="mt-4">
                  <div className="mb-1.5 flex items-center justify-between text-[10px] font-bold">
                    <span className="text-slate-500">Integrity</span>
                    <span className="tabular-nums text-white">{intelUnit.health} HP</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-slate-800">
                    <div
                      className={`h-full rounded-full ${intelUnit.health > 55 ? 'bg-emerald-400' : intelUnit.health > 25 ? 'bg-amber-400' : 'bg-rose-400'}`}
                      style={{ width: `${intelUnit.health}%` }}
                    />
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-2">
                  {[
                    intelUnit.type === 'Support Truck' ? ['HEAL', `+${HEAL_AMOUNT}`] : ['ATK', intelUnit.attack],
                    ['DEF', intelUnit.defense],
                    ['MOVE', intelUnit.moveRange],
                    intelUnit.type === 'Support Truck' ? ['HEAL RANGE', HEAL_RANGE] : ['RANGE', intelUnit.attackRange],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-lg border border-slate-700/60 bg-slate-950/35 px-2.5 py-2">
                      <p className="text-[9px] font-black tracking-wider text-slate-600">{label}</p>
                      <p className="mt-0.5 text-sm font-black tabular-nums text-slate-100">{value}</p>
                    </div>
                  ))}
                </div>

                {supporting && (
                  <div className="mt-3 space-y-2 text-[11px] leading-4">
                    <div className="rounded-lg border border-violet-400/25 bg-violet-400/10 p-2 text-violet-200">
                      <p className="flex items-center justify-between font-bold">
                        <span>{passenger ? `Infantry · ${passenger.health} HP` : 'Infantry seat'}</span>
                        <span>{passenger ? '1 / 1' : '0 / 1'}</span>
                      </p>
                      <p className="mt-1">{passenger ? 'The passenger is lost if the truck is destroyed.' : 'Load adjacent Infantry. Unload on open land beside the truck.'}</p>
                    </div>
                    <p className="text-slate-300">Move and choose one action for 1 AP. Heal up to {HEAL_AMOUNT} HP, load or unload. Cannot attack.</p>
                  </div>
                )}

                {intelCooldown > 0 && (
                  <p className="mt-3 rounded-lg border border-amber-400/20 bg-amber-400/[0.07] px-2.5 py-2 text-[10px] font-bold text-amber-200">
                    Recharging · {intelCooldown}s
                  </p>
                )}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-slate-700 bg-slate-950/25 px-3 py-5 text-center">
                <IconTarget size={22} className="mx-auto text-slate-600" aria-hidden="true" />
                <p className="mt-2 text-xs font-bold text-slate-300">No unit selected</p>
                <p className="mt-1 text-[10px] leading-4 text-slate-500">Choose a Red unit to act or a Blue unit to inspect its range.</p>
              </div>
            )}
          </section>

          <section className="hud-panel rounded-xl p-3.5" aria-labelledby="field-guide-heading">
            <div className="mb-3 flex items-center gap-2">
              <IconMouse size={15} className="text-cyan-300" aria-hidden="true" />
              <p id="field-guide-heading" className="hud-label">Field guide</p>
            </div>

            <div className="grid grid-cols-3 gap-1.5 text-center">
              {[
                ['Drag', 'Rotate'],
                ['Scroll', 'Zoom'],
                ['Right-drag', 'Pan'],
              ].map(([control, action]) => (
                <div key={action} className="rounded-lg border border-slate-700/60 bg-slate-950/35 px-1.5 py-2">
                  <p className="text-[9px] font-bold text-slate-300">{control}</p>
                  <p className="mt-0.5 text-[8px] text-slate-600">{action}</p>
                </div>
              ))}
            </div>

            <ol className="mt-4 space-y-2.5">
              {[
                'Tap a Blue unit to see where it can attack, including after moving. Enemy range shows all threats.',
                'Select a Red unit on the battlefield.',
                'Move on blue tiles. Red badges show damage. Tap a target to attack.',
                'Artillery can move or attack once per cooldown.',
                'Infantry can board purple trucks. Trucks can heal, load or unload.',
                'Capture cities. Tap an empty red factory to build units.',
              ].map((instruction, index) => (
                <li key={instruction} className="flex gap-2.5 text-[10px] leading-4 text-slate-400">
                  <span className="grid h-5 w-5 shrink-0 place-items-center rounded-md bg-slate-800 text-[9px] font-black text-cyan-300">{index + 1}</span>
                  {instruction}
                </li>
              ))}
            </ol>

            <p className="mt-4 border-t border-slate-700/60 pt-3 text-[10px] leading-4 text-slate-500">
              A move and follow-up attack or truck action cost 1 AP total. Units recharge in {COOLDOWN_DURATION / 1000}s.
              Both teams recover 1 AP every {AP_REGEN_INTERVAL / 1000}s.
            </p>

            <div className="mt-4 grid grid-cols-2 gap-1.5">
              {([
                ['Infantry', IconSword],
                ['Tank', IconShield],
                ['Artillery', IconTarget],
                ['Chopper', IconHelicopter],
                ['Support Truck', IconTruck],
              ] as const).map(([label, UnitIcon]) => (
                <div key={label} className="flex items-center gap-1.5 rounded-lg bg-slate-950/35 px-2 py-1.5 text-[9px] font-bold text-slate-400 last:col-span-2 last:text-emerald-300">
                  <UnitIcon size={12} className="text-slate-300" aria-hidden="true" /> {label}
                </div>
              ))}
            </div>
          </section>
        </aside>
      </div>

      {factoryMenu && !winner && (
        <FactoryMenu
          screenX={factoryMenu.screenX}
          screenY={factoryMenu.screenY}
          funds={resources.Red}
          ap={actionPoints.Red}
          onBuy={handleBuyUnit}
          onDismiss={() => setFactoryMenu(null)}
        />
      )}
    </div>
  );
};

export default Game;
