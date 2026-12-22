import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createServer } from 'vite';

const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
});
after(() => vite.close());
const { calculateAttackRange, enemyAttackRange, generateInitialGrid } = await vite.ssrLoadModule('/src/lib/grid.ts');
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

test('enemy reach includes one legal move and one shot, counting each attacker only once', () => {
  for (const [type, radius] of [['Infantry', 4], ['Tank', 6], ['Chopper', 8], ['Artillery', 3], ['Support Truck', 0]]) {
    const grid = generateInitialGrid(Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill('Plain')));
    const enemy = createUnit(type, [1, 1], 'Blue');
    grid[1][1].unit = enemy;
    const { counts, attackers } = enemyAttackRange(grid, enemy.id);
    assert.equal(attackers, radius ? 1 : 0);
    for (const { position: [x, y] } of grid.flat()) {
      const distance = Math.abs(x - 1) + Math.abs(y - 1);
      assert.equal(counts[y][x], distance > 0 && distance <= radius ? 1 : 0, `${type} at ${x},${y}`);
    }
    assert.deepEqual(calculateAttackRange(enemy, grid), []);
  }
});

test('roads extend Tank reach, forests slow it, and Choppers and Artillery ignore both', () => {
  for (const terrain of ['Road', 'Forest']) {
    const grid = generateInitialGrid(Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill(terrain)));
    for (const [type, reach] of [['Tank', terrain === 'Road' ? 11 : 3], ['Chopper', 8], ['Artillery', 3]]) {
      grid[0][0].unit = createUnit(type, [0, 0], 'Blue');
      const { counts } = enemyAttackRange(grid);
      assert.equal(counts[2][reach - 2], 1);
      assert.equal(counts[3][reach - 2], 0);
    }
  }
});

test('a Tank needs an open firing tile and cannot drive through an opponent', () => {
  const { grid, defender: tank } = setup('Infantry', 'Tank', 6);
  const threatened = () => enemyAttackRange(grid, tank.id).counts[1][1];
  assert.equal(threatened(), 1);
  assert.deepEqual(calculateAttackRange(tank, grid), []);
  grid[1][4].unit = createUnit('Infantry', [4, 1], 'Red');
  assert.equal(threatened(), 0);
  grid[1][4].unit = createUnit('Support Truck', [4, 1], 'Blue');
  assert.equal(threatened(), 1);
  grid[1][2].unit = createUnit('Support Truck', [2, 1], 'Blue');
  assert.equal(threatened(), 0);
});

test('overlapping range counts each exposed unit once and agrees with legal targets', () => {
  const { grid, defender, attacker } = setup('Tank', 'Infantry');
  const cannon = createUnit('Artillery', [0, 0], 'Blue');
  grid[0][0].unit = cannon;
  grid[1][0].terrain = TERRAIN_TYPES.Mountain;
  const before = structuredClone(grid);
  const single = enemyAttackRange(grid, cannon.id);
  assert.equal(single.counts.flat().filter(Boolean).length, 9);
  assert.equal(single.counts[1][1], 1);
  assert.equal(single.exposed, 1);
  assert.deepEqual(calculateAttackRange(cannon, grid), [attacker.position]);
  assert.deepEqual(calculateAttackRange(defender, grid), [attacker.position]);
  const all = enemyAttackRange(grid);
  assert.equal(all.attackers, 2);
  assert.equal(all.counts[1][1], 2);
  assert.equal(all.exposed, 1);
  assert.deepEqual(grid, before);
});

test('inspecting an enemy follows its ID across moves and ends when it leaves the board', () => {
  const { grid, defender, attacker } = setup();
  assert.equal(enemyAttackRange(grid, attacker.id), null);
  grid[1][2].unit = null;
  grid[5][6].unit = { ...defender, position: [6, 5] };
  const range = enemyAttackRange(grid, defender.id);
  assert.equal(range.counts[1][1], 0);
  assert.equal(range.counts[5][7], 1);
  assert.equal(range.exposed, 0);
  grid[5][6].unit = null;
  assert.equal(enemyAttackRange(grid, defender.id), null);
  assert.equal(enemyAttackRange(grid).attackers, 0);
});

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
