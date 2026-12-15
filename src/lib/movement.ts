import type { Player, Unit, UnitType } from '../types/game';

export interface UnitMove {
  path: [number, number][];
  player: Player;
  type: UnitType;
  start: number;
  duration: number;
}

export type ActiveMoves = Record<string, UnitMove>;

const stepMs: Record<UnitType, number> = { Infantry: 285, Tank: 205, Artillery: 240, Chopper: 175, 'Support Truck': 220 };

export function createMove(unit: Unit, path: UnitMove['path'], start: number): UnitMove {
  const duration = Math.min(1750, 240 + (path.length - 1) * stepMs[unit.type]);
  return { path, player: unit.player, type: unit.type, start, duration };
}

function smooth(t: number) {
  const v = Math.max(0, Math.min(t, 1));
  return v * v * (3 - 2 * v);
}

function pointAt(path: UnitMove['path'], distance: number) {
  const d = Math.max(0, Math.min(path.length - 1, distance));
  const index = Math.min(path.length - 2, Math.floor(d));
  const [x, z] = path[index];
  const [nx, nz] = path[index + 1];
  return { x: x + (nx - x) * (d - index), z: z + (nz - z) * (d - index) };
}

// Sample by elapsed time, so even on a slow frame the model, gauge and map
// marker agree. Keep a short acceleration ramp at each end of the route.
export function sampleMove(move: UnitMove, now: number) {
  const { path, start, duration } = move;
  const elapsed = Math.max(0, Math.min(duration, now - start));
  const ramp = 150;
  const edge = Math.min(elapsed, duration - elapsed);
  const travel = edge < ramp ? (edge * edge) / (2 * ramp) : edge - ramp / 2;
  const fraction = travel / (duration - ramp);
  const distance = (path.length - 1) * (elapsed < duration / 2 ? fraction : 1 - fraction);
  const point = pointAt(path, distance);
  const before = pointAt(path, distance - 0.25);
  const after = pointAt(path, distance + 0.25);
  const vx = after.x - before.x;
  const vz = after.z - before.z;

  return {
    // Round the bend inside the corner cell, staying on the approved route.
    x: distance < 0.25 || distance > path.length - 1.25 ? point.x : (before.x + 2 * point.x + after.x) / 4,
    z: distance < 0.25 || distance > path.length - 1.25 ? point.z : (before.z + 2 * point.z + after.z) / 4,
    distance,
    heading: Math.atan2(vx, vz),
    turn: (point.z - before.z) * (after.x - point.x) - (point.x - before.x) * (after.z - point.z),
    weight: smooth(edge / ramp),
  };
}
