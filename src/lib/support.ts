import type { Tile, Unit } from '../types/game';
import { HEAL_AMOUNT, HEAL_RANGE, UNIT_TYPES } from './constants';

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
