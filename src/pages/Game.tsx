import { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation } from 'react-router-dom';
import type { UnitType, Player, City, Unit, Tile } from '../types/game';
import { computeAIAction } from '../lib/ai';
import { calculateDamage, countPlayerUnits } from '../lib/combat';
import { GRID_SIZE, setGridSize, COOLDOWN_DURATION, AP_REGEN_INTERVAL, AI_ACTION_INTERVAL, MAX_AP, UNIT_COSTS } from '../lib/constants';
import { planMovement, generateInitialGrid, calculateMovementRange as calcMovementRange, calculateAttackRange as calcAttackRange, findEnemiesInRange as findEnemies } from '../lib/grid';
import { createUnit } from '../lib/units';
import { useUnitMoves } from '../components/useUnitMoves';
import GameBoard3D from '../components/GameBoard3D';
import MinimapOverlay from '../components/MinimapOverlay';
import MapLibreBackdrop, { type MapLibreBackdropHandle } from '../components/MapLibreBackdrop';
import { fetchRealTerrain } from '../lib/realMap';
import type { TerrainType } from '../types/game';

const DEFAULT_MAP_CENTER: [number, number] = [-73.9712, 40.7831];
const BASE_MAP_ZOOM = 18; // zoom for a 10×10 grid — scales down for larger maps
import { playAttack, playCounterAttack, playImpact, playDestroyed, playSelect, playMove, playCaptured, playVictory, playDefeat } from '../lib/sounds';
import {
  IconSword,
  IconShield,
  IconTarget,
  IconHelicopter,
  IconPlayerTrackNext,
  IconRobot,
  IconBolt,
  IconBuildingFactory,
  IconArrowLeft,
  IconMapPin,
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
  const [selectedUnit, setSelectedUnit] = useState<Unit | null>(null);
  const [movementRange, setMovementRange] = useState<[number, number][]>([]);
  const [attackRange, setAttackRange] = useState<[number, number][]>([]);
  const [gameStatus, setGameStatus] = useState<string>('Select a unit to act');
  const [resources, setResources] = useState<Record<Player, number>>({ Red: 1000, Blue: 1000 });

  // AP & Cooldown state
  const [actionPoints, setActionPoints] = useState<Record<Player, number>>({ Red: 5, Blue: 5 });
  const [unitCooldowns, setUnitCooldowns] = useState<Record<string, number>>({});
  const [now, setNow] = useState(Date.now());
  const [attackEvent, setAttackEvent] = useState<{ attackerPos: [number, number]; defenderPos: [number, number]; timestamp: number; hasCounter: boolean } | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [terrainLoading, setTerrainLoading] = useState(true);

  // Resolve against the current board when the orders appear. Blue can still
  // move or deal damage while the selected piece travels.
  const [pendingOrder, setPendingOrder] = useState<{
    unitId: string; x: number; y: number; justMoved: boolean; canCapture: boolean;
  } | null>(null);
  const actor = pendingOrder && grid[pendingOrder.y]?.[pendingOrder.x]?.unit;
  const actionMenu = pendingOrder && actor?.id === pendingOrder.unitId
    ? { ...pendingOrder, unit: actor, enemies: findEnemies(actor, pendingOrder.x, pendingOrder.y, grid) }
    : null;

  // Factory menu state: shown when clicking an owned city with no unit
  const [factoryMenu, setFactoryMenu] = useState<{ x: number; y: number } | null>(null);

  // Screen position of the last tile click, used to position popup menus
  const [menuAnchor, setMenuAnchor] = useState<{
    left: number;
    top: number;
    openAbove: boolean;
    isMobile: boolean;
  } | null>(null);

  const computeMenuAnchor = (screenX: number, screenY: number) => {
    const isMobile = window.innerWidth < 640;
    const openAbove = window.innerHeight - screenY < 220;
    const safeLeft = Math.min(window.innerWidth - 124, Math.max(124, screenX));
    setMenuAnchor({ left: safeLeft, top: screenY, openAbove, isMobile });
  };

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

    if (action.type === 'attack') {
      const target = gridRef.current[action.targetY][action.targetX].unit;
      if (target) finishMove(target.id);
      const defenderAfter = action.newGrid[action.targetY][action.targetX].unit;

      // Counter-attack: if the Red defender survived and is close-range, it retaliates
      let didCounter = false;
      if (defenderAfter && defenderAfter.attackRange === 1) {
        const [ax, ay] = action.unit.position;
        const distance = Math.abs(action.targetX - ax) + Math.abs(action.targetY - ay);
        if (distance <= 1) {
          didCounter = true;
          const attackerTerrain = action.newGrid[ay][ax].terrain;
          const counterDamage = calculateDamage(defenderAfter, action.unit, attackerTerrain);
          const blueUnit = action.newGrid[ay][ax].unit;
          if (blueUnit) {
            const newHealth = blueUnit.health - counterDamage;
            if (newHealth <= 0) {
              action.newGrid[ay][ax].unit = null;
              setTimeout(() => { playCounterAttack(isMuted); setTimeout(() => playDestroyed(isMuted), 300); }, 600);
              setGameStatus(`AI ${action.unit.type} attacked but was destroyed by counter-attack!`);
            } else {
              action.newGrid[ay][ax].unit = { ...blueUnit, health: newHealth };
              setTimeout(() => playCounterAttack(isMuted), 600);
              setGameStatus(`AI ${action.unit.type} attacked and took ${counterDamage} counter-damage!`);
            }
          }
        }
      }

      if (!didCounter) {
        setGameStatus(`AI ${action.unit.type} attacked!`);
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

  /** Find the nearest passable (non-water), unoccupied tile in the search area. */
  const findPassableTile = (grid: Tile[][], prefX: number, prefY: number): [number, number] => {
    for (let r = 0; r <= 4; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) + Math.abs(dy) !== r) continue; // ring only
          const nx = prefX + dx;
          const ny = prefY + dy;
          if (nx < 0 || nx >= GRID_SIZE || ny < 0 || ny >= GRID_SIZE) continue;
          const t = grid[ny][nx].terrain.type;
          if (t !== 'Mountain' && t !== 'Water' && !grid[ny][nx].unit) {
            return [nx, ny];
          }
        }
      }
    }
    return [prefX, prefY]; // fallback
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

    if (!unit) {
      setSelectedUnit(null);
      setMovementRange([]);
      setAttackRange([]);
      return;
    }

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

    setSelectedUnit(unit);
    playSelect(isMuted);

    // Check for nearby actions: capture or attack
    const tile = grid[y][x];
    const canCapture = unit.type === 'Infantry' && !!tile.terrain.isCity &&
      (!((tile.terrain as City).owner) || (tile.terrain as City).owner !== unit.player);
    const nearbyEnemies = findEnemies(unit, x, y, grid);

    if (canCapture || nearbyEnemies.length > 0) {
      setPendingOrder({ unitId: unit.id, x, y, justMoved: false, canCapture });
      setGameStatus(canCapture ? 'Capture, attack, or continue?' : 'Attack or continue?');
      return;
    }

    const moveRange = calcMovementRange(unit, grid);
    setMovementRange(moveRange);

    const atkRange = calcAttackRange(unit, grid);
    setAttackRange(atkRange);

    if (moveRange.length > 0 || atkRange.length > 0) {
      setGameStatus('Move or attack (each costs 1 AP)');
    } else {
      setGameStatus('No valid moves or attacks');
    }
  };

  const handleTileClick = (x: number, y: number, screenX = window.innerWidth / 2, screenY = window.innerHeight / 2) => {
    if (actionMenu) return;
    computeMenuAnchor(screenX, screenY);
    if (factoryMenu) { setFactoryMenu(null); return; } // Close factory menu on outside click

    if (!selectedUnit) {
      // Check if clicking an owned empty city → open factory
      const tile = grid[y]?.[x];
      if (tile?.terrain.isCity && !tile.unit) {
        const city = tile.terrain as City;
        if (city.owner === 'Red') {
          setFactoryMenu({ x, y });
          setGameStatus('Select a unit to produce');
          return;
        }
      }

      if (grid[y][x].unit?.player === 'Red') {
        handleUnitSelect(x, y);
      }
      return;
    }

    // Movement
    if (movementRange.some(([mx, my]) => mx === x && my === y)) {
      moveUnit(selectedUnit, x, y);
      return;
    }

    // Attack
    if (attackRange.some(([ax, ay]) => ax === x && ay === y)) {
      attackUnit(selectedUnit, x, y);
      return;
    }

    // Select another Red unit
    if (grid[y][x].unit?.player === 'Red') {
      handleUnitSelect(x, y);
      return;
    }

    // Deselect
    setSelectedUnit(null);
    setMovementRange([]);
    setAttackRange([]);
  };

  // --- Move (costs 1 AP, starts cooldown) ---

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
      setSelectedUnit(null);
      setMovementRange([]);
      setAttackRange([]);
      setGameStatus('Route unavailable. Select a unit again.');
      return;
    }

    playMove(isMuted);
    animateMove(current, path);
    const updatedGrid = grid.map(row => row.slice());
    const oldTile = grid[oldY][oldX];
    updatedGrid[oldY][oldX] = { ...oldTile, unit: null };
    if (oldTile.terrain.isCity) {
      const city = oldTile.terrain as City;
      if (city.owner !== unit.player && city.captureProgress > 0) {
        updatedGrid[oldY][oldX].terrain = { ...city, captureProgress: 0 } as City;
      }
    }

    const updatedUnit = { ...current, position: [x, y] as [number, number] };
    updatedGrid[y][x] = { ...grid[y][x], unit: updatedUnit };

    setGrid(updatedGrid);
    setActionPoints(prev => ({ ...prev, Red: prev.Red - 1 }));
    setSelectedUnit(null);
    setMovementRange([]);
    setAttackRange([]);

    // Check for actions after moving: capture city or attack nearby enemies
    const destTile = updatedGrid[y][x];
    const canCapture = updatedUnit.type === 'Infantry' && !!destTile.terrain.isCity &&
      (!(destTile.terrain as City).owner || (destTile.terrain as City).owner !== updatedUnit.player);

    const nearbyEnemies = findEnemies(updatedUnit, x, y, updatedGrid);

    if (canCapture || nearbyEnemies.length > 0) {
      setPendingOrder({ unitId: unit.id, x, y, justMoved: true, canCapture });
      setGameStatus(canCapture && nearbyEnemies.length > 0
        ? 'Capture, attack, or wait?'
        : canCapture ? 'Capture or wait?' : 'Attack or wait?');
      return;
    }

    // No actions available — start cooldown
    setUnitCooldowns(prev => ({ ...prev, [unit.id]: Date.now() + COOLDOWN_DURATION }));
    setGameStatus(`${unit.type} moved`);
  };

  // --- Capture menu handlers ---

  const handleCapture = () => {
    if (!actionMenu) return;
    const { unit, x, y } = actionMenu;

    if (actionPoints.Red <= 0) {
      setGameStatus('No AP to capture! Wait for regeneration');
      return;
    }

    const updatedGrid = [...grid];
    const city = updatedGrid[y][x].terrain as City;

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

    updatedGrid[y][x].terrain = city;
    setGrid(updatedGrid);
    setActionPoints(prev => ({ ...prev, Red: prev.Red - 1 }));
    setUnitCooldowns(prev => ({ ...prev, [unit.id]: Date.now() + COOLDOWN_DURATION }));
    setPendingOrder(null);
  };

  // --- Factory: buy units on owned cities ---

  const handleBuyUnit = (unitType: UnitType) => {
    if (!factoryMenu) return;
    const { x, y } = factoryMenu;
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
    updatedGrid[y][x].unit = newUnit;

    setGrid(updatedGrid);
    setResources(prev => ({ ...prev, Red: prev.Red - cost }));
    setActionPoints(prev => ({ ...prev, Red: prev.Red - 1 }));
    setUnitCooldowns(prev => ({ ...prev, [newUnit.id]: Date.now() + COOLDOWN_DURATION }));
    setFactoryMenu(null);
    setGameStatus(`Produced ${unitType} for $${cost}`);
  };

  const handleWait = () => {
    if (!actionMenu) return;
    const { unit, justMoved } = actionMenu;
    setPendingOrder(null);

    if (justMoved) {
      // Unit already spent AP on movement — start cooldown
      setUnitCooldowns(prev => ({ ...prev, [unit.id]: Date.now() + COOLDOWN_DURATION }));
      setGameStatus(`${unit.type} is waiting`);
    } else {
      // Unit was already here — show move/attack options instead
      const moveRange = calcMovementRange(unit, grid);
      const atkRange = calcAttackRange(unit, grid);
      setSelectedUnit(unit);
      setMovementRange(moveRange);
      setAttackRange(atkRange);
      setGameStatus('Move or attack (each costs 1 AP)');
    }
  };

  const handleAttackFromMenu = (enemyX: number, enemyY: number) => {
    if (!actionMenu) return;
    const { unit, justMoved } = actionMenu;

    if (actionPoints.Red <= 0) {
      setGameStatus('No AP to attack!');
      return;
    }

    const updatedGrid = [...grid];
    const defender = updatedGrid[enemyY]?.[enemyX]?.unit;
    if (!defender) {
      setPendingOrder(null);
      setGameStatus('Target is no longer available');
      return;
    }
    finishMove(defender.id);
    const terrain = updatedGrid[enemyY][enemyX].terrain;
    const damage = calculateDamage(unit, defender, terrain);
    const updatedDefender = { ...defender, health: defender.health - damage };

    let didCounter = false;
    playAttack(isMuted);
    if (updatedDefender.health <= 0) {
      updatedGrid[enemyY][enemyX].unit = null;
      setTimeout(() => playDestroyed(isMuted), 450);
      setGameStatus(`${defender.type} destroyed!`);
    } else {
      updatedGrid[enemyY][enemyX].unit = updatedDefender;
      setTimeout(() => playImpact(isMuted), 450);

      // Counter-attack: close-range enemy strikes back based on its remaining health
      const [ax, ay] = unit.position;
      const distance = Math.abs(enemyX - ax) + Math.abs(enemyY - ay);
      if (updatedDefender.attackRange === 1 && distance <= 1) {
        didCounter = true;
        const attackerTerrain = updatedGrid[ay][ax].terrain;
        const counterDamage = calculateDamage(updatedDefender, unit, attackerTerrain);
        const updatedAttacker = { ...unit, health: unit.health - counterDamage };
        if (updatedAttacker.health <= 0) {
          updatedGrid[ay][ax].unit = null;
          setTimeout(() => { playCounterAttack(isMuted); setTimeout(() => playDestroyed(isMuted), 300); }, 600);
          setGameStatus(`${defender.type} took ${damage} dmg and counter-attacked, destroying ${unit.type}!`);
        } else {
          updatedGrid[ay][ax].unit = updatedAttacker;
          setTimeout(() => playCounterAttack(isMuted), 600);
          setGameStatus(`${defender.type} took ${damage} dmg and counter-attacked for ${counterDamage}!`);
        }
      } else {
        setGameStatus(`${defender.type} took ${damage} damage!`);
      }
    }

    setAttackEvent({ attackerPos: unit.position, defenderPos: [enemyX, enemyY], timestamp: performance.now(), hasCounter: didCounter });
    setTimeout(() => setAttackEvent(null), didCounter ? 1400 : 800);
    setGrid(updatedGrid);
    // Only deduct AP if the unit didn't already spend AP on moving
    if (!justMoved) {
      setActionPoints(prev => ({ ...prev, Red: prev.Red - 1 }));
    }
    setUnitCooldowns(prev => ({ ...prev, [unit.id]: Date.now() + COOLDOWN_DURATION }));
    setPendingOrder(null);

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

  // --- Attack (costs 1 AP, starts cooldown) ---

  const attackUnit = (attacker: Unit, x: number, y: number) => {
    if (actionPoints.Red <= 0) {
      setGameStatus('No AP!');
      return;
    }

    const updatedGrid = [...grid];
    const defender = grid[y]?.[x]?.unit;
    if (!defender) {
      setGameStatus('Target is no longer available');
      return;
    }
    finishMove(defender.id);
    const terrain = grid[y][x].terrain;
    const damage = calculateDamage(attacker, defender, terrain);
    const updatedDefender = { ...defender, health: defender.health - damage };

    let didCounter = false;
    playAttack(isMuted);
    if (updatedDefender.health <= 0) {
      updatedGrid[y][x].unit = null;
      setTimeout(() => playDestroyed(isMuted), 450);
      setGameStatus(`${defender.type} destroyed!`);
    } else {
      updatedGrid[y][x].unit = updatedDefender;
      setTimeout(() => playImpact(isMuted), 450);

      // Counter-attack: close-range enemy strikes back based on its remaining health
      const [ax, ay] = attacker.position;
      const distance = Math.abs(x - ax) + Math.abs(y - ay);
      if (updatedDefender.attackRange === 1 && distance <= 1) {
        didCounter = true;
        const attackerTerrain = grid[ay][ax].terrain;
        const counterDamage = calculateDamage(updatedDefender, attacker, attackerTerrain);
        const updatedAttacker = { ...attacker, health: attacker.health - counterDamage };
        if (updatedAttacker.health <= 0) {
          updatedGrid[ay][ax].unit = null;
          setTimeout(() => { playCounterAttack(isMuted); setTimeout(() => playDestroyed(isMuted), 300); }, 600);
          setGameStatus(`${defender.type} took ${damage} dmg and counter-attacked, destroying ${attacker.type}!`);
        } else {
          updatedGrid[ay][ax].unit = updatedAttacker;
          setTimeout(() => playCounterAttack(isMuted), 600);
          setGameStatus(`${defender.type} took ${damage} dmg and counter-attacked for ${counterDamage}!`);
        }
      } else {
        setGameStatus(`${defender.type} took ${damage} damage!`);
      }
    }

    setAttackEvent({ attackerPos: attacker.position, defenderPos: [x, y], timestamp: performance.now(), hasCounter: didCounter });
    setTimeout(() => setAttackEvent(null), didCounter ? 1400 : 800);
    setGrid(updatedGrid);
    setActionPoints(prev => ({ ...prev, Red: prev.Red - 1 }));
    setUnitCooldowns(prev => ({ ...prev, [attacker.id]: Date.now() + COOLDOWN_DURATION }));
    setSelectedUnit(null);
    setMovementRange([]);
    setAttackRange([]);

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
    if (actionMenu) return;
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
  const liveSelectedUnit = selectedUnit
    ? grid.flat().find(tile => tile.unit?.id === selectedUnit.id)?.unit ?? null
    : null;
  const selectedCooldown = liveSelectedUnit ? getCooldownRemaining(liveSelectedUnit.id) : 0;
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
              disabled={!!actionMenu || actionPoints.Red <= 0 || redUnitCount === 0}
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
            attackRange={attackRange}
            unitCooldowns={unitCooldowns}
            now={now}
            onTileClick={handleTileClick}
            attackEvent={attackEvent}
            mapBackdropRef={mapBackdropRef}
          />

          <div className="pointer-events-none absolute left-3 top-3 z-20 max-w-[calc(100%-7rem)] rounded-lg border border-white/15 bg-slate-950/78 px-3 py-2 shadow-xl backdrop-blur-md sm:max-w-sm">
            <p className="text-[8px] font-black uppercase tracking-[0.16em] text-cyan-300">Command feed</p>
            <p className="mt-0.5 truncate text-xs font-bold text-white">{gameStatus}</p>
          </div>

          <div className="pointer-events-none absolute right-3 top-3 z-20 hidden items-center gap-2 rounded-lg border border-white/15 bg-slate-950/78 px-3 py-2 text-[10px] font-bold text-slate-200 shadow-xl backdrop-blur-md sm:flex">
            <IconMapPin size={13} className="text-cyan-300" aria-hidden="true" />
            {MAP_SIZE}×{MAP_SIZE} GRID
          </div>

          <MinimapOverlay grid={grid} moves={moves} />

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
              {liveSelectedUnit && <span className="text-[9px] font-black uppercase tracking-wider text-cyan-300">Selected</span>}
            </div>

            {liveSelectedUnit ? (
              <div>
                <div className="flex items-center gap-3">
                  <span className="grid h-10 w-10 place-items-center rounded-xl border border-rose-400/25 bg-rose-400/10">
                    {getUnitIcon(liveSelectedUnit.type)}
                  </span>
                  <div className="min-w-0">
                    <p className="font-black text-white">{liveSelectedUnit.type}</p>
                    <p className="mt-0.5 text-[10px] text-slate-500">
                      Grid {liveSelectedUnit.position[0] + 1}, {liveSelectedUnit.position[1] + 1}
                    </p>
                  </div>
                </div>

                <div className="mt-4">
                  <div className="mb-1.5 flex items-center justify-between text-[10px] font-bold">
                    <span className="text-slate-500">Integrity</span>
                    <span className="tabular-nums text-white">{liveSelectedUnit.health} HP</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-slate-800">
                    <div
                      className={`h-full rounded-full ${liveSelectedUnit.health > 55 ? 'bg-emerald-400' : liveSelectedUnit.health > 25 ? 'bg-amber-400' : 'bg-rose-400'}`}
                      style={{ width: `${liveSelectedUnit.health}%` }}
                    />
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-2">
                  {[
                    ['ATK', liveSelectedUnit.attack],
                    ['DEF', liveSelectedUnit.defense],
                    ['MOVE', liveSelectedUnit.moveRange],
                    ['RANGE', liveSelectedUnit.attackRange],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-lg border border-slate-700/60 bg-slate-950/35 px-2.5 py-2">
                      <p className="text-[9px] font-black tracking-wider text-slate-600">{label}</p>
                      <p className="mt-0.5 text-sm font-black tabular-nums text-slate-100">{value}</p>
                    </div>
                  ))}
                </div>

                {selectedCooldown > 0 && (
                  <p className="mt-3 rounded-lg border border-amber-400/20 bg-amber-400/[0.07] px-2.5 py-2 text-[10px] font-bold text-amber-200">
                    Recharging · {selectedCooldown}s
                  </p>
                )}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-slate-700 bg-slate-950/25 px-3 py-5 text-center">
                <IconTarget size={22} className="mx-auto text-slate-600" aria-hidden="true" />
                <p className="mt-2 text-xs font-bold text-slate-300">No unit selected</p>
                <p className="mt-1 text-[10px] leading-4 text-slate-500">Choose a Red unit to inspect its combat profile.</p>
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
                'Select a Red unit on the battlefield.',
                'Move on blue tiles or attack on red tiles.',
                'Capture cities and produce reinforcements.',
              ].map((instruction, index) => (
                <li key={instruction} className="flex gap-2.5 text-[10px] leading-4 text-slate-400">
                  <span className="grid h-5 w-5 shrink-0 place-items-center rounded-md bg-slate-800 text-[9px] font-black text-cyan-300">{index + 1}</span>
                  {instruction}
                </li>
              ))}
            </ol>

            <p className="mt-4 border-t border-slate-700/60 pt-3 text-[10px] leading-4 text-slate-500">
              Actions cost 1 AP. Units recharge in {COOLDOWN_DURATION / 1000}s; both teams recover 1 AP every {AP_REGEN_INTERVAL / 1000}s.
            </p>

            <div className="mt-4 grid grid-cols-2 gap-1.5">
              {([
                ['Infantry', IconSword],
                ['Tank', IconShield],
                ['Artillery', IconTarget],
                ['Chopper', IconHelicopter],
              ] as const).map(([label, UnitIcon]) => (
                <div key={label} className="flex items-center gap-1.5 rounded-lg bg-slate-950/35 px-2 py-1.5 text-[9px] font-bold text-slate-400">
                  <UnitIcon size={12} className="text-slate-300" aria-hidden="true" /> {label}
                </div>
              ))}
            </div>
          </section>
        </aside>
      </div>

      {/* Factory menu portal */}
      {factoryMenu && menuAnchor && createPortal(
        <div
          className="fixed z-[9999]"
          style={menuAnchor.isMobile
            ? { left: 12, right: 12, bottom: 12 }
            : {
                left: menuAnchor.left,
                top: menuAnchor.top,
                transform: menuAnchor.openAbove ? 'translate(-50%, -100%)' : 'translate(-50%, 8px)',
              }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="factory-menu-heading"
        >
          <div className="hud-panel w-full space-y-2 rounded-2xl p-3 shadow-2xl sm:w-60">
            <div className="mx-auto mb-1 h-1 w-9 rounded-full bg-slate-700 sm:hidden" />
            <div className="flex items-center justify-between gap-3 pb-1">
              <p id="factory-menu-heading" className="flex items-center gap-2 text-xs font-black text-white">
                <IconBuildingFactory size={15} className="text-emerald-300" aria-hidden="true" /> Factory orders
              </p>
              <span className="text-[10px] font-bold tabular-nums text-emerald-300">${resources.Red.toLocaleString()}</span>
            </div>
            {(['Infantry', 'Tank', 'Artillery', 'Chopper'] as UnitType[]).map(unitType => (
              <button
                key={unitType}
                type="button"
                className="focus-ring flex min-h-11 w-full items-center justify-between rounded-xl border border-slate-700/70 bg-slate-950/50 px-3 text-xs font-bold text-slate-100 transition hover:border-emerald-400/40 hover:bg-emerald-400/10 disabled:cursor-not-allowed disabled:opacity-35"
                onClick={() => handleBuyUnit(unitType)}
                disabled={resources.Red < UNIT_COSTS[unitType] || actionPoints.Red <= 0}
              >
                <span className="flex items-center gap-1">{getUnitIcon(unitType)} {unitType}</span>
                <span className="tabular-nums text-emerald-300">${UNIT_COSTS[unitType]}</span>
              </button>
            ))}
            <button
              type="button"
              className="focus-ring min-h-10 w-full rounded-xl text-xs font-bold text-slate-400 transition hover:bg-slate-800 hover:text-white"
              onClick={() => setFactoryMenu(null)}
            >
              Cancel
            </button>
          </div>
        </div>,
        document.body
      )}

      {/* Action menu portal */}
      {actionMenu && !moves[actionMenu.unit.id] && menuAnchor && createPortal(
        <div
          className="fixed z-[9999]"
          style={menuAnchor.isMobile
            ? { left: 12, right: 12, bottom: 12 }
            : {
                left: menuAnchor.left,
                top: menuAnchor.top,
                transform: menuAnchor.openAbove ? 'translate(-50%, -100%)' : 'translate(-50%, 8px)',
              }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="action-menu-heading"
        >
          <div className="hud-panel w-full space-y-2 rounded-2xl p-3 shadow-2xl sm:w-56">
            <div className="mx-auto mb-1 h-1 w-9 rounded-full bg-slate-700 sm:hidden" />
            <div className="flex items-center justify-between gap-3 pb-1">
              <p id="action-menu-heading" className="text-xs font-black text-white">{actionMenu.unit.type} orders</p>
              <span className="text-[10px] font-bold text-cyan-300">{actionMenu.justMoved ? 'Positioned' : 'Ready'}</span>
            </div>
            {actionMenu.canCapture && (
              <>
                <p className="whitespace-nowrap rounded-lg bg-amber-400/[0.07] px-2.5 py-2 text-[10px] font-semibold text-amber-100">
                  Capture: {(grid[actionMenu.y]?.[actionMenu.x]?.terrain as City)?.captureProgress ?? 0}/20 (+{Math.floor(actionMenu.unit.health / 10)})
                </p>
                <button
                  type="button"
                  className="focus-ring min-h-11 w-full rounded-xl bg-amber-400 px-3 text-xs font-black text-amber-950 transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-40"
                  onClick={handleCapture}
                  disabled={actionPoints.Red <= 0}
                >
                  Capture {actionMenu.justMoved ? '' : '(1 AP)'}
                </button>
              </>
            )}
            {actionMenu.enemies.map((enemy) => (
              <button
                key={enemy.unit.id}
                type="button"
                className="focus-ring flex min-h-11 w-full items-center justify-between rounded-xl bg-rose-500 px-3 text-xs font-black text-white transition hover:bg-rose-400 disabled:cursor-not-allowed disabled:opacity-40"
                onClick={() => handleAttackFromMenu(enemy.x, enemy.y)}
                disabled={actionPoints.Red <= 0 && !actionMenu.justMoved}
              >
                <span>Attack {enemy.unit.type}</span>
                <span className="tabular-nums text-rose-100">{enemy.unit.health} HP</span>
              </button>
            ))}
            <button
              type="button"
              className="focus-ring min-h-10 w-full rounded-xl text-xs font-bold text-slate-400 transition hover:bg-slate-800 hover:text-white"
              onClick={handleWait}
            >
              {actionMenu.justMoved ? 'Wait' : 'Cancel'}
            </button>
          </div>
        </div>,
        document.body
      )}

    </div>
  );
};

export default Game;
