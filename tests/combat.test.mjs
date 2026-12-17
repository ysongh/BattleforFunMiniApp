import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createServer } from 'vite';

const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
});
after(() => vite.close());
const { generateInitialGrid } = await vite.ssrLoadModule('/src/lib/grid.ts');
const { createUnit } = await vite.ssrLoadModule('/src/lib/units.ts');
const { applyAttack, previewAttack } = await vite.ssrLoadModule('/src/lib/combat.ts');
const { computeAIAction } = await vite.ssrLoadModule('/src/lib/ai.ts');
const { GRID_SIZE, TERRAIN_TYPES } = await vite.ssrLoadModule('/src/lib/constants.ts');

function setup(from = 'Tank', to = 'Infantry', distance = 1) {
  const grid = generateInitialGrid(Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill('Plain')));
  const attacker = createUnit(from, [1, 1], 'Red');
  const defender = createUnit(to, [1 + distance, 1], 'Blue');
  grid[1][1].unit = attacker;
  grid[1][1 + distance].unit = defender;
  return { grid, attacker, defender };
}

test('preview uses both terrain bonuses and applying it leaves the original board untouched', () => {
  const { grid, attacker, defender } = setup();
  grid[1][1].terrain = TERRAIN_TYPES.City;
  grid[1][2].terrain = TERRAIN_TYPES.Forest;
  const before = structuredClone(grid);
  const preview = previewAttack(attacker, defender, grid);
  assert.deepEqual(preview, { attacker, defender, damage: 64, defenderHP: 36, counterDamage: 19, attackerHP: 81 });
  const result = applyAttack(grid, preview);
  assert.equal(result[1][2].unit.health, 36);
  assert.equal(result[1][1].unit.health, 81);
  assert.deepEqual(grid, before);
});

test('a finishing hit is capped at remaining HP and prevents a counterattack', () => {
  const { grid, attacker, defender } = setup();
  defender.health = 15;
  const preview = previewAttack(attacker, defender, grid);
  assert.equal(preview.damage, 15);
  assert.equal(preview.defenderHP, 0);
  assert.equal(preview.counterDamage, 0);
  const result = applyAttack(grid, preview);
  assert.equal(result[1][2].unit, null);
  assert.equal(result[1][1].unit.health, 100);
});

test('a lethal counterattack removes the attacker and leaves the wounded defender', () => {
  const { grid, attacker, defender } = setup();
  attacker.health = 20;
  const preview = previewAttack(attacker, defender, grid);
  assert.equal(preview.counterDamage, 20);
  assert.equal(preview.attackerHP, 0);
  const result = applyAttack(grid, preview);
  assert.equal(result[1][1].unit, null);
  assert.equal(result[1][2].unit.health, 35);
});

test('distant, ranged and unarmed defenders cannot counter', () => {
  for (const [type, distance] of [['Infantry', 3], ['Support Truck', 1], ['Artillery', 1], ['Chopper', 1]]) {
    const { grid, attacker, defender } = setup('Artillery', type, distance);
    const preview = previewAttack(attacker, defender, grid);
    assert.ok(preview.defenderHP > 0);
    assert.equal(preview.counterDamage, 0);
    assert.equal(preview.attackerHP, 100);
  }
});

test('fractional terrain damage is preserved in the preview and on the board', () => {
  const { grid, attacker, defender } = setup('Tank', 'Artillery');
  grid[1][2].terrain = TERRAIN_TYPES.Forest;
  const preview = previewAttack(attacker, defender, grid);
  assert.equal(preview.damage, 69.5);
  assert.equal(preview.defenderHP, 30.5);
  assert.equal(applyAttack(grid, preview)[1][2].unit.health, 30.5);
});

test('AI attacks resolve the same exchange with a single counterattack', () => {
  const { grid, attacker, defender } = setup('Infantry', 'Tank');
  const preview = previewAttack(defender, attacker, grid);
  const action = computeAIAction({ grid, actionPoints: 1, cooldowns: {}, difficulty: 'medium', funds: 0 });
  assert.equal(action.type, 'attack');
  assert.equal(action.damage, 65);
  assert.equal(action.counterDamage, 25);
  assert.deepEqual(action.newGrid, applyAttack(grid, preview));
});
