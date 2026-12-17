import type { AttackPreview, Unit, Terrain, Tile } from '../types/game';
import { GRID_SIZE } from './constants';

export const calculateDamage = (attacker: Unit, defender: Unit, defenderTerrain: Terrain): number => {
  if (attacker.attack <= 0) return 0;
  const terrainDefense = defender.defense * (defenderTerrain.defenseBonus / 100);
  const damage = Math.max(0, attacker.attack - (defender.defense + terrainDefense));
  return Math.min(defender.health, Math.max(10, damage));
};

// Both sides use the same exchange. Only a surviving adjacent melee unit can return fire.
export function previewAttack(attacker: Unit, defender: Unit, grid: Tile[][]): AttackPreview {
  const [ax, ay] = attacker.position;
  const [dx, dy] = defender.position;
  const damage = calculateDamage(attacker, defender, grid[dy][dx].terrain);
  const defenderHP = defender.health - damage;
  const adjacent = Math.abs(ax - dx) + Math.abs(ay - dy) === 1;
  const counterDamage = damage > 0 && defenderHP > 0 && adjacent && defender.attackRange === 1
    ? calculateDamage({ ...defender, health: defenderHP }, attacker, grid[ay][ax].terrain)
    : 0;
  return { attacker, defender, damage, counterDamage, defenderHP, attackerHP: attacker.health - counterDamage };
}

export function applyAttack(grid: Tile[][], preview: AttackPreview): Tile[][] {
  const result = grid.map(row => row.slice());
  const update = (unit: Unit, health: number) => {
    const [x, y] = unit.position;
    result[y][x] = { ...grid[y][x], unit: health > 0 ? { ...unit, health } : null };
  };
  update(preview.defender, preview.defenderHP);
  if (preview.counterDamage > 0) update(preview.attacker, preview.attackerHP);
  return result;
}

export const countPlayerUnits = (grid: Tile[][], player: 'Red' | 'Blue'): number => {
  let count = 0;
  for (let y = 0; y < GRID_SIZE; y++) {
    for (let x = 0; x < GRID_SIZE; x++) {
      const unit = grid[y]?.[x]?.unit;
      if (unit?.player === player) count += unit.passenger ? 2 : 1;
    }
  }
  return count;
};
