import type { Tile, Unit } from '../types/game';
import { HEAL_AMOUNT, HEAL_RANGE, UNIT_TYPES } from './constants';
import { planMovement, vacateTile } from './grid';

export function missingHealth(unit: Unit) {
  return Math.max(0, UNIT_TYPES[unit.type].health - unit.health);
}

export function healAmount(unit: Unit) {
  return Math.min(HEAL_AMOUNT, missingHealth(unit));
}

export function healTargets(truck: Unit, grid: Tile[][]): [number, number][] {
  if (truck.type !== 'Support Truck') return [];
  const [x, y] = truck.position;
  const targets: [number, number][] = [];
  for (let dy = -HEAL_RANGE; dy <= HEAL_RANGE; dy++) {
    for (let dx = -HEAL_RANGE; dx <= HEAL_RANGE; dx++) {
      if (Math.abs(dx) + Math.abs(dy) > HEAL_RANGE) continue;
      const ally = grid[y + dy]?.[x + dx]?.unit;
      if (ally && ally.id !== truck.id && ally.player === truck.player && ally.health > 0 && missingHealth(ally)) {
        targets.push(ally.position);
      }
    }
  }
  return targets;
}

// Resolve against the board after any movement, for both human and AI orders.
export function healUnit(truck: Unit, grid: Tile[][], x: number, y: number) {
  const [tx, ty] = truck.position;
  if (grid[ty]?.[tx]?.unit?.id !== truck.id) return null;
  const target = grid[y]?.[x]?.unit;
  if (!target || !healTargets(truck, grid).some(([hx, hy]) => hx === x && hy === y)) return null;

  const amount = healAmount(target);
  const newGrid = grid.slice();
  newGrid[y] = grid[y].slice();
  newGrid[y][x] = { ...grid[y][x], unit: { ...target, health: target.health + amount } };
  return { newGrid, amount, target };
}

const directions = [[0, -1], [1, 0], [0, 1], [-1, 0]];

// Boarding is an action from beside the truck. After moving, only the
// Infantry's current tile can be used, just like a follow-up attack.
export function boardingRoutes(infantry: Unit, grid: Tile[][], movement?: ReturnType<typeof planMovement>) {
  const routes = new Map<Unit, [number, number][]>();
  if (infantry.type !== 'Infantry' || infantry.health <= 0) return routes;
  const stops = [infantry.position, ...(movement?.destinations ?? [])];
  for (const stop of stops) {
    const [x, y] = stop;
    for (const [dx, dy] of directions) {
      const truck = grid[y + dy]?.[x + dx]?.unit;
      if (truck?.type !== 'Support Truck' || truck.player !== infantry.player || truck.passenger) continue;
      const path = stop === infantry.position ? [stop] : movement?.pathTo(x, y);
      if (!path?.length) continue;
      const route = routes.get(truck);
      if (!route || path.length + 1 < route.length) routes.set(truck, [...path, truck.position]);
    }
  }
  return routes;
}

export function boardInfantry(infantry: Unit, grid: Tile[][], x: number, y: number, justMoved: boolean) {
  const [ix, iy] = infantry.position;
  const current = grid[iy]?.[ix]?.unit;
  const truck = grid[y]?.[x]?.unit;
  if (current?.id !== infantry.id || current.type !== 'Infantry' || truck?.type !== 'Support Truck') return null;
  const movement = justMoved ? undefined : planMovement(current, grid);
  const path = boardingRoutes(current, grid, movement).get(truck);
  if (!path) return null;
  return { type: 'board' as const, ...loadPassenger(truck, current, grid), path };
}

function loadPassenger(truck: Unit, infantry: Unit, grid: Tile[][]) {
  const [tx, ty] = truck.position;
  const { position: [x, y], ...passenger } = infantry;
  const newGrid = grid.slice();
  newGrid[ty] = grid[ty].slice();
  if (y !== ty) newGrid[y] = grid[y].slice();
  newGrid[ty][tx] = { ...grid[ty][tx], unit: { ...truck, passenger } };
  newGrid[y][x] = vacateTile(grid[y][x]);
  return { passenger, newGrid };
}

export function transportTargets(truck: Unit, grid: Tile[][]): [number, number][] {
  if (truck.type !== 'Support Truck') return [];
  const [x, y] = truck.position;
  const targets: [number, number][] = [];
  for (const [dx, dy] of directions) {
    const tile = grid[y + dy]?.[x + dx];
    if (!tile) continue;
    const { unit } = tile;
    if (truck.passenger) {
      if (!unit && tile.terrain.type !== 'Water') targets.push(tile.position);
    } else if (unit?.type === 'Infantry' && unit.player === truck.player && unit.health > 0) {
      targets.push(tile.position);
    }
  }
  return targets;
}

// Resolve against the live truck so a stale order cannot overwrite a passenger.
export function transportUnit(truck: Unit, grid: Tile[][], x: number, y: number) {
  const [tx, ty] = truck.position;
  const current = grid[ty]?.[tx]?.unit;
  if (current?.id !== truck.id || current.passenger?.id !== truck.passenger?.id) return null;
  if (!transportTargets(current, grid).some(([px, py]) => px === x && py === y)) return null;

  const tile = grid[y][x];
  if (!current.passenger) {
    return tile.unit ? { type: 'load' as const, ...loadPassenger(current, tile.unit, grid) } : null;
  }

  const newGrid = grid.slice();
  newGrid[ty] = grid[ty].slice();
  if (y !== ty) newGrid[y] = grid[y].slice();
  const { passenger, ...empty } = current;
  newGrid[ty][tx] = { ...grid[ty][tx], unit: empty };
  newGrid[y][x] = { ...tile, unit: { ...passenger, position: [x, y] } };
  return { type: 'unload' as const, passenger, newGrid };
}
