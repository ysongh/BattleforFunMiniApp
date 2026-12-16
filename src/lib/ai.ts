import type { Unit, Tile, UnitType, City } from '../types/game';
import { GRID_SIZE, HEAL_RANGE, UNIT_COSTS } from './constants';
import { calculateDamage } from './combat';
import { planMovement } from './grid';
import { createUnit } from './units';
import { healUnit, missingHealth, transportTargets, transportUnit } from './support';

interface AIContext {
  grid: Tile[][];
  actionPoints: number;
  cooldowns: Record<string, number>;
  difficulty: 'easy' | 'medium' | 'hard';
  funds: number;
}

type AIAction = {
  type: 'attack';
  unit: Unit;
  targetX: number;
  targetY: number;
  damage: number;
  newGrid: Tile[][];
} | {
  type: 'move';
  unit: Unit;
  path: [number, number][];
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  newGrid: Tile[][];
} | {
  type: 'heal';
  unit: Unit;
  target: Unit;
  amount: number;
  path: [number, number][];
  newGrid: Tile[][];
} | {
  type: 'load' | 'unload';
  unit: Unit;
  path: [number, number][];
  newGrid: Tile[][];
} | {
  type: 'produce';
  unit: Unit;
  unitType: UnitType;
  x: number;
  y: number;
  cost: number;
  newGrid: Tile[][];
};

function moveTruck(truck: Unit, grid: Tile[][], position: [number, number]) {
  const [x, y] = position;
  const [fromX, fromY] = truck.position;
  if (x === fromX && y === fromY) return { moved: truck, newGrid: grid };
  const moved = { ...truck, position };
  const newGrid = grid.map(row => row.slice());
  newGrid[fromY][fromX] = { ...grid[fromY][fromX], unit: null };
  newGrid[y][x] = { ...grid[y][x], unit: moved };
  return { moved, newGrid };
}

// Give distant Infantry a ride only if the truck can get ahead of them.
// Once aboard, choose the open drop tile closest to the opposing team.
function transportAction(truck: Unit, grid: Tile[][], enemies: { x: number; y: number }[]): AIAction | null {
  const { destinations, pathTo } = planMovement(truck, grid);
  const distance = ([x, y]: [number, number]) =>
    Math.min(...enemies.map(e => Math.abs(e.x - x) + Math.abs(e.y - y)));
  let best: { position: [number, number]; target: [number, number]; score: number } | undefined;
  for (const position of [truck.position, ...destinations]) {
    for (const target of transportTargets({ ...truck, position }, grid)) {
      const away = distance(target);
      if (!truck.passenger && (away < 5 || distance(position) >= away)) continue;
      const score = truck.passenger ? -away : away;
      if (!best || score > best.score) best = { position, target, score };
    }
  }
  if (!best) return null;
  const { moved, newGrid } = moveTruck(truck, grid, best.position);
  const result = transportUnit(moved, newGrid, ...best.target);
  return result && { ...result, unit: truck, path: pathTo(...best.position) };
}

// Try the weakest reachable ally first. If none is within one move, close
// the distance without using a turn to drive an idle truck toward enemies.
function supportAction(truck: Unit, injured: Unit[], grid: Tile[][]): AIAction | null {
  const allies = injured.filter(ally => ally.id !== truck.id).sort((a, b) => a.health - b.health);
  if (!allies.length) return null;

  const [fromX, fromY] = truck.position;
  const { destinations, pathTo } = planMovement(truck, grid);
  let destination: [number, number] | undefined;
  let target: Unit | undefined;
  for (const ally of allies) {
    const [x, y] = ally.position;
    const distance = ([tx, ty]: [number, number]) => Math.abs(x - tx) + Math.abs(y - ty);
    let best = truck.position;
    for (const pos of destinations) {
      if (distance(pos) < distance(best)) best = pos;
    }
    if (distance(best) <= HEAL_RANGE) {
      destination = best;
      target = ally;
      break;
    }
    if (best !== truck.position) destination ??= best;
  }
  if (!destination) return null;

  const [toX, toY] = destination;
  const path = pathTo(toX, toY);
  const { moved, newGrid } = moveTruck(truck, grid, destination);
  if (!target) return { type: 'move', unit: truck, fromX, fromY, toX, toY, path, newGrid };

  const result = healUnit(moved, newGrid, ...target.position);
  return result && { type: 'heal', unit: truck, path, ...result };
}

export const computeAIAction = (ctx: AIContext): AIAction | null => {
  const { grid, actionPoints, cooldowns, difficulty, funds } = ctx;
  const currentTime = Date.now();

  if (actionPoints <= 0 || grid.length === 0) return null;

  const trucks: Unit[] = [];
  const injured: Unit[] = [];
  // Find available Blue units (not on cooldown)
  const available: { unit: Unit; x: number; y: number }[] = [];
  for (let y = 0; y < GRID_SIZE; y++) {
    for (let x = 0; x < GRID_SIZE; x++) {
      const unit = grid[y][x].unit;
      if (unit?.player === 'Blue') {
        if (missingHealth(unit)) injured.push(unit);
        if (unit.type === 'Support Truck') {
          trucks.push(unit);
          continue;
        }
        const cd = cooldowns[unit.id];
        if (!cd || currentTime >= cd) {
          available.push({ unit, x, y });
        }
      }
    }
  }

  // Find all Red units
  const redUnits: { unit: Unit; x: number; y: number }[] = [];
  // Blue-owned empty cities (factory candidates)
  const blueFactories: { x: number; y: number }[] = [];
  for (let y = 0; y < GRID_SIZE; y++) {
    for (let x = 0; x < GRID_SIZE; x++) {
      const tile = grid[y][x];
      const unit = tile.unit;
      if (unit?.player === 'Red') redUnits.push({ unit, x, y });
      if (tile.terrain.isCity && !unit && (tile.terrain as City).owner === 'Blue') {
        blueFactories.push({ x, y });
      }
    }
  }
  if (redUnits.length === 0) return null;

  let approach: AIAction | null = null;
  const readyTrucks = trucks.filter(truck => !(cooldowns[truck.id] > currentTime));
  for (const truck of readyTrucks) {
    if (truck.passenger) {
      const drop = transportAction(truck, grid, redUnits);
      if (drop) return drop;
    }
    const action = supportAction(truck, injured, grid);
    if (action?.type === 'heal') return action;
    approach ??= action;
  }

  // ── Produce a unit from an owned, empty city (if affordable) ─────────────
  // Preferred order by difficulty: hard/medium favour Tank when outnumbered.
  const blueCount = available.length;
  const redCount = redUnits.length;
  const outnumbered = blueCount < redCount;

  if (blueFactories.length > 0) {
    const order: UnitType[] = difficulty === 'easy'
      ? ['Infantry', 'Tank', 'Artillery', 'Chopper']
      : outnumbered
        ? ['Tank', 'Chopper', 'Artillery', 'Infantry']
        : ['Artillery', 'Tank', 'Chopper', 'Infantry'];

    if (!trucks.length && injured.length) order.unshift('Support Truck');
    const affordable = order.find(t => funds >= UNIT_COSTS[t]);
    if (affordable) {
      const factory = blueFactories[Math.floor(Math.random() * blueFactories.length)];
      const newGrid: Tile[][] = grid.map(row =>
        row.map(tile => ({
          ...tile,
          unit: tile.unit ? { ...tile.unit } : null,
          terrain: { ...tile.terrain },
        }))
      );
      const newUnit = createUnit(affordable, [factory.x, factory.y], 'Blue');
      newGrid[factory.y][factory.x].unit = newUnit;
      return {
        type: 'produce',
        unit: newUnit,
        unitType: affordable,
        x: factory.x,
        y: factory.y,
        cost: UNIT_COSTS[affordable],
        newGrid,
      };
    }
  }

  // Pick a unit — prefer those that can attack
  let chosen: { unit: Unit; x: number; y: number };
  const canAttack = available.filter(({ unit, x, y }) =>
    unit.attackRange > 0 && redUnits.some(red => {
      const dist = Math.abs(red.x - x) + Math.abs(red.y - y);
      return dist <= unit.attackRange;
    })
  );

  if (!canAttack.length) {
    if (approach) return approach;
    for (const truck of readyTrucks) {
      if (truck.passenger) continue;
      const pickup = transportAction(truck, grid, redUnits);
      if (pickup) return pickup;
    }
  }
  if (!available.length) return null;

  if (difficulty === 'easy') {
    chosen = available[Math.floor(Math.random() * available.length)];
  } else if (canAttack.length > 0) {
    chosen = canAttack[Math.floor(Math.random() * canAttack.length)];
  } else {
    chosen = available[Math.floor(Math.random() * available.length)];
  }

  const { unit, x: ux, y: uy } = chosen;

  // Deep copy grid for modification
  const newGrid: Tile[][] = grid.map(row =>
    row.map(tile => ({
      ...tile,
      unit: tile.unit ? { ...tile.unit } : null,
      terrain: { ...tile.terrain },
    }))
  );

  // Try to attack first
  const attackTargets = redUnits.filter(red => {
    const dist = Math.abs(red.x - ux) + Math.abs(red.y - uy);
    return dist <= unit.attackRange;
  });

  if (attackTargets.length > 0 && unit.attackRange > 0) {
    let target: typeof attackTargets[0];
    if (difficulty === 'easy') {
      target = attackTargets[Math.floor(Math.random() * attackTargets.length)];
    } else if (difficulty === 'hard') {
      target = attackTargets.reduce((best, t) => {
        const dmg = calculateDamage(unit, t.unit, grid[t.y][t.x].terrain);
        const bestDmg = calculateDamage(unit, best.unit, grid[best.y][best.x].terrain);
        const tScore = t.unit.health <= dmg ? 10000 : 1000 - t.unit.health;
        const bestScore = best.unit.health <= bestDmg ? 10000 : 1000 - best.unit.health;
        return tScore > bestScore ? t : best;
      });
    } else {
      target = attackTargets.reduce((w, t) => t.unit.health < w.unit.health ? t : w);
    }

    const damage = calculateDamage(unit, target.unit, newGrid[target.y][target.x].terrain);
    const newHealth = target.unit.health - damage;
    if (newHealth <= 0) {
      newGrid[target.y][target.x].unit = null;
    } else {
      newGrid[target.y][target.x].unit = { ...target.unit, health: newHealth };
    }

    return { type: 'attack', unit, targetX: target.x, targetY: target.y, damage, newGrid };
  }

  // No attack possible — move toward nearest enemy
  const nearestEnemy = redUnits.reduce((nearest, red) => {
    const dist = Math.abs(red.x - ux) + Math.abs(red.y - uy);
    const nearestDist = Math.abs(nearest.x - ux) + Math.abs(nearest.y - uy);
    return dist < nearestDist ? red : nearest;
  });

  const { destinations: validMoves, pathTo } = planMovement(unit, grid);
  if (validMoves.length === 0) return null;

  let bestPos: [number, number];
  if (difficulty === 'easy') {
    bestPos = validMoves[Math.floor(Math.random() * validMoves.length)];
  } else {
    bestPos = validMoves.reduce((best, [nx, ny]) => {
      const dist = Math.abs(nx - nearestEnemy.x) + Math.abs(ny - nearestEnemy.y);
      const bestDist = Math.abs(best[0] - nearestEnemy.x) + Math.abs(best[1] - nearestEnemy.y);
      return dist < bestDist ? [nx, ny] as [number, number] : best;
    });
  }

  newGrid[uy][ux].unit = null;
  newGrid[bestPos[1]][bestPos[0]].unit = { ...unit, position: bestPos };

  return {
    type: 'move', unit, fromX: ux, fromY: uy, toX: bestPos[0], toY: bestPos[1],
    path: pathTo(...bestPos), newGrid,
  };
};
