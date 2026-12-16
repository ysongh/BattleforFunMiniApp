import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createServer } from 'vite';

// Run with node --test. Use the game's TypeScript loader without opening a port.
const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
});
after(() => vite.close());
const { generateInitialGrid } = await vite.ssrLoadModule('/src/lib/grid.ts');
const { createUnit } = await vite.ssrLoadModule('/src/lib/units.ts');
const { healUnit, transportTargets, transportUnit } = await vite.ssrLoadModule('/src/lib/support.ts');
const { countPlayerUnits } = await vite.ssrLoadModule('/src/lib/combat.ts');
const { computeAIAction } = await vite.ssrLoadModule('/src/lib/ai.ts');
const { GRID_SIZE, TERRAIN_TYPES } = await vite.ssrLoadModule('/src/lib/constants.ts');

function board() {
  return generateInitialGrid(Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill('Plain')));
}

test('boarding preserves the Infantry, resets capture and leaves other orders independent', () => {
  const grid = board();
  const truck = createUnit('Support Truck', [1, 1], 'Red');
  const infantry = { ...createUnit('Infantry', [2, 1], 'Red'), health: 55 };
  grid[1][1].unit = truck;
  grid[1][2].unit = infantry;
  grid[1][2].terrain = { ...TERRAIN_TYPES.City, owner: null, captureProgress: 10 };
  grid[0][1].unit = createUnit('Infantry', [1, 0], 'Blue');
  grid[1][0].unit = { ...createUnit('Tank', [0, 1], 'Red'), health: 91 };
  grid[0][0].unit = createUnit('Infantry', [0, 0], 'Red');
  grid[2][1].terrain = TERRAIN_TYPES.Water;

  assert.deepEqual(transportTargets(truck, grid), [[2, 1]]);
  assert.equal(transportUnit(truck, grid, 1, 0), null);
  assert.equal(healUnit(truck, grid, 2, 1).newGrid[1][2].unit.health, 80);
  const { newGrid: loaded } = transportUnit(truck, grid, 2, 1);
  const carrying = loaded[1][1].unit;
  assert.equal(loaded[1][2].unit, null);
  assert.equal(loaded[1][2].terrain.captureProgress, 0);
  assert.equal(grid[1][2].terrain.captureProgress, 10);
  assert.equal(countPlayerUnits(loaded, 'Red'), countPlayerUnits(grid, 'Red'));
  assert.equal(transportUnit(truck, loaded, 2, 1), null);
  assert.equal(transportUnit(carrying, loaded, 1, 2), null);
  assert.equal(transportUnit(carrying, loaded, 0, 1), null);

  const { newGrid: healed } = healUnit(carrying, loaded, 0, 1);
  assert.equal(healed[1][0].unit.health, 100);
  assert.equal(healed[1][1].unit.passenger.health, 55);
  const { newGrid: dropped } = transportUnit(carrying, healed, 2, 1);
  assert.deepEqual(dropped[1][2].unit, infantry);
  assert.equal(dropped[1][1].unit.passenger, undefined);
  assert.equal(transportUnit(carrying, dropped, 2, 1), null);
});

test('AI transport waits for cooldown and delivers one passenger on a new tile', () => {
  const grid = board();
  const truck = createUnit('Support Truck', [7, 7], 'Blue');
  const infantry = createUnit('Infantry', [8, 8], 'Blue');
  grid[7][7].unit = truck;
  grid[8][8].unit = infantry;
  grid[0][0].unit = createUnit('Infantry', [0, 0], 'Red');
  const context = { grid, cooldowns: {}, actionPoints: 1, difficulty: 'medium', funds: 0 };
  const pickup = computeAIAction(context);
  assert.equal(pickup.type, 'load');
  assert.equal(pickup.newGrid[8][8].unit, null);
  const next = { ...context, grid: pickup.newGrid };
  assert.equal(computeAIAction({ ...next, cooldowns: { [truck.id]: Date.now() + 10000 } }), null);
  assert.equal(computeAIAction({ ...next, actionPoints: 0 }), null);
  const delivery = computeAIAction(next);
  assert.equal(delivery.type, 'unload');
  const passengers = delivery.newGrid.flat().filter(tile => tile.unit?.id === infantry.id);
  assert.equal(passengers.length, 1);
  assert.notDeepEqual(passengers[0].position, infantry.position);
  assert.equal(countPlayerUnits(delivery.newGrid, 'Blue'), 2);
});

test('a full truck cannot board another unit and its passenger is lost with it', () => {
  const grid = board();
  const truck = { ...createUnit('Support Truck', [0, 0], 'Red'), health: 5 };
  grid[0][0].unit = truck;
  grid[1][0].unit = createUnit('Infantry', [0, 1], 'Red');
  grid[0][1].unit = createUnit('Infantry', [1, 0], 'Red');
  const { newGrid: loaded } = transportUnit(truck, grid, 0, 1);
  assert.equal(transportUnit(loaded[0][0].unit, loaded, 1, 0), null);
  loaded[1][0].unit = createUnit('Infantry', [0, 1], 'Blue');
  const action = computeAIAction({ grid: loaded, cooldowns: {}, actionPoints: 1, difficulty: 'medium', funds: 0 });
  assert.equal(action.newGrid[0][0].unit, null);
  assert.equal(countPlayerUnits(action.newGrid, 'Red'), 1);
});
