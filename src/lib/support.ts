import type { Tile, Unit } from '../types/game';
import { HEAL_AMOUNT, HEAL_RANGE, UNIT_TYPES } from './constants';
import { vacateTile } from './grid';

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

  const newGrid = grid.slice();
  newGrid[ty] = grid[ty].slice();
  if (y !== ty) newGrid[y] = grid[y].slice();
  const tile = grid[y][x];
  if (current.passenger) {
    const { passenger, ...empty } = current;
    newGrid[ty][tx] = { ...grid[ty][tx], unit: empty };
    newGrid[y][x] = { ...tile, unit: { ...passenger, position: [x, y] } };
    return { type: 'unload' as const, passenger, newGrid };
  }
  if (!tile.unit) return null;
  const { position: _, ...passenger } = tile.unit;
  newGrid[ty][tx] = { ...grid[ty][tx], unit: { ...current, passenger } };
  newGrid[y][x] = vacateTile(tile);
  return { type: 'load' as const, passenger, newGrid };
}
