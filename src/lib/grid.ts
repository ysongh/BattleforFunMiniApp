import type { TerrainType, City, Player, Unit, Tile } from '../types/game';
import { GRID_SIZE, TERRAIN_TYPES } from './constants';

export const getTerrainColor = (terrain: TerrainType): string => {
  switch (terrain) {
    case 'Plain': return 'bg-green-200';
    case 'Mountain': return 'bg-gray-500';
    case 'Forest': return 'bg-green-600';
    case 'City': return 'bg-yellow-200';
    case 'Road': return 'bg-yellow-600';
    case 'Water': return 'bg-blue-500';
    default: return 'bg-green-200';
  }
};

export const getUnitColor = (player: Player): string => {
  return player === 'Red' ? 'bg-red-500' : 'bg-blue-500';
};

export const getCityOwnerColor = (city: City): string => {
  if (!city.owner) return 'border-gray-600';
  return city.owner === 'Red' ? 'border-red-600' : 'border-blue-600';
};

/**
 * Build the initial 10×10 grid.
 *
 * When `terrainOverride` is supplied (real OSM data from realMap.ts) the
 * terrain types come directly from that array and the random painting pass
 * is skipped entirely.  When omitted the original random generation runs.
 */
export const generateInitialGrid = (terrainOverride?: TerrainType[][]): Tile[][] => {
  const grid: Tile[][] = [];

  for (let y = 0; y < GRID_SIZE; y++) {
    grid[y] = [];
    for (let x = 0; x < GRID_SIZE; x++) {
      const type: TerrainType = terrainOverride?.[y]?.[x] ?? 'Plain';
      grid[y][x] = {
        position: [x, y],
        terrain: TERRAIN_TYPES[type],
        unit: null,
      };
    }
  }

  // Only apply random terrain painting when no real-world data was provided.
  if (!terrainOverride) {
    for (let i = 0; i < 30; i++) {
      const x = Math.floor(Math.random() * GRID_SIZE);
      const y = Math.floor(Math.random() * GRID_SIZE);
      grid[y][x].terrain = TERRAIN_TYPES.Mountain;
    }
    for (let i = 0; i < 40; i++) {
      const x = Math.floor(Math.random() * GRID_SIZE);
      const y = Math.floor(Math.random() * GRID_SIZE);
      grid[y][x].terrain = TERRAIN_TYPES.Forest;
    }
    for (let i = 0; i < 15; i++) {
      const x = Math.floor(Math.random() * GRID_SIZE);
      const y = Math.floor(Math.random() * GRID_SIZE);
      grid[y][x].terrain = TERRAIN_TYPES.City;
    }
    for (let i = 0; i < 3; i++) {
      const startX = Math.floor(Math.random() * GRID_SIZE);
      let x = startX;
      for (let y = 0; y < GRID_SIZE; y++) {
        grid[y][x].terrain = TERRAIN_TYPES.Road;
        if (Math.random() > 0.7 && x > 0 && x < GRID_SIZE - 1)
          x += Math.random() > 0.5 ? 1 : -1;
      }
    }
    for (let i = 0; i < 3; i++) {
      const startY = Math.floor(Math.random() * GRID_SIZE);
      let y = startY;
      for (let x = 0; x < GRID_SIZE; x++) {
        grid[y][x].terrain = TERRAIN_TYPES.Road;
        if (Math.random() > 0.7 && y > 0 && y < GRID_SIZE - 1)
          y += Math.random() > 0.5 ? 1 : -1;
      }
    }
  }

  return grid;
};

// Leaving a partially captured city breaks the capture, including when boarding.
export function vacateTile(tile: Tile): Tile {
  const city = tile.terrain.isCity ? tile.terrain as City : null;
  if (city && city.owner !== tile.unit?.player && city.captureProgress > 0) {
    return { ...tile, unit: null, terrain: { ...city, captureProgress: 0 } as City };
  }
  return { ...tile, unit: null };
}

interface Step {
  position: [number, number];
  cost: number;
  previous?: Step;
}

// Keep the predecessor for each cheapest route so highlights, AI choices and
// animation all agree. Friendly units permit transit but never a landing.
export function planMovement(unit: Unit, grid: Tile[][]) {
  const origin: Step = { position: unit.position, cost: 0 };
  const best = new Map<string, Step>([[unit.position.join(','), origin]]);
  const queue = [origin];
  const destinations: [number, number][] = [];

  while (queue.length) {
    queue.sort((a, b) => a.cost - b.cost);
    const current = queue.shift();
    if (!current || best.get(current.position.join(',')) !== current) continue;
    const [x, y] = current.position;
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const tile = grid[y + dy]?.[x + dx];
      if (!tile || (tile.unit && tile.unit.player !== unit.player)) continue;
      const cost = current.cost + (unit.type === 'Chopper' ? 1 : tile.terrain.movementCost);
      const key = tile.position.join(',');
      const known = best.get(key);
      if (cost > unit.moveRange || (known && known.cost <= cost)) continue;

      const step: Step = { position: tile.position, cost, previous: current };
      best.set(key, step);
      queue.push(step);
      if (!tile.unit && !known) destinations.push(tile.position);
    }
  }

  function pathTo(x: number, y: number): [number, number][] {
    if (grid[y]?.[x]?.unit) return [];
    const path: [number, number][] = [];
    for (let step = best.get(`${x},${y}`); step; step = step.previous) path.push(step.position);
    return path.reverse();
  }

  return { destinations, pathTo };
}

export const calculateMovementRange = (unit: Unit, grid: Tile[][]) => planMovement(unit, grid).destinations;

// Artillery spends its whole action moving. Other units can follow up, including truck orders.
export const canActAfterMoving = (unit: Unit) => unit.type !== 'Artillery';

export function inAttackRange(unit: Unit, x: number, y: number) {
  const distance = Math.abs(unit.position[0] - x) + Math.abs(unit.position[1] - y);
  return unit.attack > 0 && distance > 0 && distance <= unit.attackRange;
}

// Range includes empty tiles a unit might move onto. Only opposing pieces
// within that footprint are valid attack orders.
function attackTiles(unit: Unit, grid: Tile[][]) {
  const [x, y] = unit.position;
  const tiles: Tile[] = [];
  for (let nx = x - unit.attackRange; nx <= x + unit.attackRange; nx++) {
    for (let ny = y - unit.attackRange; ny <= y + unit.attackRange; ny++) {
      const tile = grid[ny]?.[nx];
      if (tile && inAttackRange(unit, nx, ny)) tiles.push(tile);
    }
  }
  return tiles;
}

export const calculateAttackRange = (unit: Unit, grid: Tile[][]): [number, number][] =>
  attackTiles(unit, grid).filter(tile => tile.unit && tile.unit.player !== unit.player).map(tile => tile.position);

function threatenedTiles(unit: Unit, grid: Tile[][]) {
  // Multiple firing positions still count as a single attacker on each tile.
  const tiles = new Set(attackTiles(unit, grid));
  if (canActAfterMoving(unit)) {
    for (const position of calculateMovementRange(unit, grid)) {
      for (const tile of attackTiles({ ...unit, position }, grid)) tiles.add(tile);
    }
    const [x, y] = unit.position;
    tiles.delete(grid[y][x]);
  }
  return tiles;
}

export function enemyAttackRange(grid: Tile[][], unitId?: string) {
  const counts = grid.map(row => row.map(() => 0));
  let source: Unit | null = null;
  let attackers = 0;
  let exposed = 0;
  for (const row of grid) {
    for (const { unit } of row) {
      if (unit?.player !== 'Blue' || (unitId && unit.id !== unitId)) continue;
      if (unitId) source = unit;
      if (!unit.attackRange || !unit.attack) continue;
      attackers++;
      for (const tile of threatenedTiles(unit, grid)) {
        const [x, y] = tile.position;
        if (tile.unit?.player === 'Red' && counts[y][x] === 0) exposed++;
        counts[y][x]++;
      }
    }
  }
  // A destroyed or embarked unit no longer has an independent position.
  if (unitId && !source) return null;
  return { counts, source, attackers, exposed };
}

export type EnemyRange = NonNullable<ReturnType<typeof enemyAttackRange>>;

export const findEnemiesInRange = (unit: Unit, ux: number, uy: number, grid: Tile[][]): { unit: Unit; x: number; y: number }[] => {
  const enemies: { unit: Unit; x: number; y: number }[] = [];
  for (const tile of attackTiles({ ...unit, position: [ux, uy] }, grid)) {
    const [x, y] = tile.position;
    if (tile.unit && tile.unit.player !== unit.player) enemies.push({ unit: tile.unit, x, y });
  }
  return enemies;
};
