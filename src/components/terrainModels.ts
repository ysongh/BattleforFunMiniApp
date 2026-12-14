import * as THREE from 'three';
import type { City, Player, Tile } from '../types/game';
import { Model, type XYZ } from './model';

function facet(m: Model, color: string, at: XYZ, size: XYZ) {
  m.add(new THREE.DodecahedronGeometry(1).scale(...size), color, at, [0, at[0] * 7, 0]);
}

function pine(m: Model, x: number, z: number, h: number, spruce = false) {
  const leaves = spruce ? ['#12504a', '#187463', '#37a17e'] : ['#1f623c', '#329351', '#77bc53'];
  m.add(new THREE.CylinderGeometry(h * 0.048, h * 0.072, h * 0.4, 6), '#874f32', [x, 0.04 + h * 0.2, z]);
  for (let i = 0; i < 3; i++) {
    const crown = new THREE.ConeGeometry(h * (0.32 - i * 0.052), h * 0.46, 7);
    m.add(crown, leaves[i], [x, 0.04 + h * (0.41 + 0.18 * i), z], [0, i * 0.38, 0]);
  }
}

function broadleaf(m: Model, x: number, z: number, h: number) {
  m.add(new THREE.CylinderGeometry(0.045 * h, 0.073 * h, h * 0.58, 6), '#74452f', [x, 0.05 + h * 0.29, z]);
  facet(m, '#5b9c3b', [x, 0.05 + h * 0.59, z], [h * 0.41, h * 0.35, h * 0.39]);
  facet(m, '#a6ce47', [x + 0.055 * h, 0.05 + h * 0.8, z], [h * 0.31, h * 0.27, h * 0.32]);
}

function wildflowers(m: Model, x: number, z: number) {
  for (const side of [-1, 1]) {
    facet(m, '#82b74c', [x + side * 0.049, 0.05, z], [0.075, 0.056, 0.064]);
    facet(m, side > 0 ? '#ffbf31' : '#fff9d4', [x + side * 0.065, 0.105, z], [0.027, 0.024, 0.027]);
  }
}

function forest(m: Model, variant: number) {
  // A low shelf of turf with a darker edge under the canopy.
  m.add(new THREE.CylinderGeometry(0.427, 0.45, 0.048, 10), '#426943', [0, 0.024, 0]);
  m.add(new THREE.CylinderGeometry(0.363, 0.43, 0.028, 10), '#7caa49', [0, 0.062, 0]);
  pine(m, -0.125, -0.084, variant === 1 ? 0.55 : 0.69, true);
  if (variant === 0) pine(m, 0.195, -0.105, 0.51);
  else broadleaf(m, 0.18, -0.094, variant === 1 ? 0.59 : 0.48);
  if (variant === 1) broadleaf(m, -0.174, 0.165, 0.395);
  else pine(m, -0.184, 0.16, 0.405);
  pine(m, 0.137, 0.213, 0.36, true);
  facet(m, '#c4c9b0', [-0.028, 0.085, 0.304], [0.069, 0.061, 0.058]);
  wildflowers(m, 0.299, 0.092);
}

// Each successive ring follows the same ridges. Vary the snow line between
// ridges to create a jagged cap that meets the rock without a gap.
function summit(m: Model, x: number, z: number, r: number, h: number) {
  const radii = [1, 0.69, 0.37, 0];
  const colors = ['#58677b', '#8996a6', '#f3fbff'];
  for (let band = 0; band < 3; band++) {
    const layer = new THREE.CylinderGeometry(radii[band + 1], radii[band], 1, 9, 1, true);
    const pos = layer.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const ring = pos.getY(i) > 0 ? band + 1 : band;
      const a = Math.atan2(pos.getX(i), pos.getZ(i));
      const edge = Math.cos(4 * a + x * 8);
      const height = [0, 0.32 + 0.045 * edge, 0.65 + 0.128 * edge, 1][ring];
      const width = r * (1 + 0.11 * Math.sin(3 * a)) * (1 - 0.28 * height * edge);
      pos.setXYZ(i, pos.getX(i) * width + height * r * 0.14, h * height, pos.getZ(i) * width);
    }
    m.add(layer, colors[band], [x, 0.038, z]);
  }
}

function mountain(m: Model, variant: number) {
  m.add(new THREE.CylinderGeometry(0.391, 0.45, 0.058, 9), '#637768', [0, 0.029, 0]);
  summit(m, -0.073, -0.063, 0.346, variant === 2 ? 0.58 : 0.695);
  summit(m, 0.197, 0.088, 0.225, variant === 1 ? 0.38 : 0.473);
  summit(m, -0.192, 0.169, 0.206, variant === 2 ? 0.427 : 0.316);
  facet(m, '#808994', [0.041, 0.082, 0.323], [0.11, 0.084, 0.087]);
  facet(m, '#a1a9ae', [-0.103, 0.067, 0.362], [0.073, 0.065, 0.067]);
  pine(m, 0.274, -0.167, 0.249, true);
  pine(m, 0.189, 0.309, 0.21);
}

const chalk = '#fff2d7';
const slate = '#3a4b60';
const glass = '#25516a';

function tower(m: Model, x: number, z: number, levels: number, wall: string, trim: string, hipRoof = false) {
  const h = levels * 0.133;
  const roof = h + 0.057;
  m.box(wall, [x, 0.057 + h / 2, z], [0.308, h, 0.324]);
  // Wrapping windows and corner piers keep the facade legible from all four sides.
  for (let i = 0; i < levels; i++) {
    m.box(i === levels - 1 ? '#42819a' : glass, [x, 0.129 + i * 0.133, z], [0.314, 0.079, 0.33]);
  }
  for (const dx of [-0.135, 0, 0.135]) {
    m.box(wall, [x + dx, roof - h / 2, z], [0.033, h, 0.346]);
  }
  m.box(wall, [x, roof - h / 2, z], [0.328, h, 0.036]);
  m.box(trim, [x, roof, z], [0.354, 0.042, 0.37]);
  if (hipRoof) {
    m.add(new THREE.ConeGeometry(0.26, 0.156, 4), '#d47545', [x, roof + 0.095, z], [0, Math.PI / 4, 0]);
    m.box('#8c523d', [x + 0.102, roof + 0.08, z - 0.072], [0.048, 0.125, 0.054]);
    return;
  }
  m.box(slate, [x, roof + 0.025, z], [0.299, 0.022, 0.313]);
  m.box('#b6c1c7', [x + 0.055, roof + 0.061, z - 0.046], [0.12, 0.055, 0.122]);
  m.drum('#50637a', [x + 0.055, roof + 0.092, z - 0.046], 0.044, 0.011);
  m.box('#91a7b4', [x - 0.076, roof + 0.052, z + 0.084], [0.066, 0.034, 0.087]);
}

function city(m: Model, variant: number, owner: Player | null) {
  const trim = owner === 'Red' ? '#ff3347' : owner === 'Blue' ? '#2684ff' : '#e79e35';
  m.box(slate, [0, 0.017, 0], [0.855, 0.034, 0.826], 0.016);
  m.box(owner ? trim : '#c3b59d', [0, 0.043, 0], [0.842, 0.029, 0.815], 0.012);
  m.box('#dbd7c5', [0, 0.059, 0], [0.772, 0.013, 0.746]);

  const towerX = variant === 1 ? 0.186 : -0.186;
  const floors = variant === 2 ? 3 : 4;
  tower(m, towerX, -0.15, floors, variant === 1 ? '#df9d77' : chalk, owner ? trim : chalk);
  tower(m, -towerX, 0.102, variant === 1 ? 3 : 2, variant === 0 ? '#e7ab7a' : '#b5d2d7', chalk, variant === 0);

  // Street-level entrance with a striped awning.
  m.box('#d18756', [towerX, 0.16, 0.144], [0.304, 0.196, 0.218]);
  m.box(glass, [towerX, 0.133, 0.258], [0.219, 0.139, 0.016]);
  m.box(chalk, [towerX, 0.131, 0.271], [0.018, 0.134, 0.013]);
  m.box(slate, [towerX, 0.263, 0.138], [0.319, 0.029, 0.246]);
  for (let i = -2; i <= 2; i++) {
    m.box(i % 2 ? chalk : trim, [towerX + i * 0.064, 0.226, 0.281], [0.064, 0.039, 0.105], 0, [0.27, 0, 0]);
  }
  broadleaf(m, -towerX * 1.31, 0.307, 0.23);
  if (variant === 2) {
    // A pair of striped chimney stacks on the industrial block.
    for (const x of [-towerX - 0.072, -towerX + 0.072]) {
      m.drum('#b86346', [x, 0.285, -0.205], 0.065, 0.46, undefined, 0.046);
      m.drum(chalk, [x, 0.433, -0.205], 0.053, 0.05);
      m.drum(slate, [x, 0.516, -0.205], 0.056, 0.039);
    }
  } else if (variant === 1) {
    // A timber water tower between the two apartment buildings.
    for (const dx of [-0.06, 0.06]) {
      m.box(slate, [-towerX + dx, 0.193, -0.208], [0.034, 0.268, 0.036]);
    }
    m.drum('#c78247', [-towerX, 0.391, -0.208], 0.115, 0.19);
    for (const y of [0.32, 0.456]) m.drum(slate, [-towerX, y, -0.208], 0.12, 0.021);
    m.add(new THREE.ConeGeometry(0.144, 0.097, 10), '#4f7386', [-towerX, 0.53, -0.208]);
  } else {
    broadleaf(m, -towerX, -0.203, 0.32);
  }

  if (owner) {
    const y = floors * 0.133 + 0.086;
    const pole = towerX * 0.66;
    const direction = -Math.sign(pole);
    m.drum(slate, [pole, y + 0.143, -0.106], 0.019, 0.306);
    m.box(trim, [pole + direction * 0.14, y + 0.213, -0.106], [0.28, 0.163, 0.032], 0, [-0.36, 0, 0]);
    m.box(chalk, [pole + direction * 0.05, y + 0.213, -0.106], [0.031, 0.165, 0.036], 0, [-0.36, 0, 0]);
    facet(m, '#ffc34f', [pole, y + 0.312, -0.106], [0.031, 0.031, 0.031]);
  }
}

// Clockwise from +Z. Adjacent cells use the same endpoints at their shared edge.
const sides = [[0, 1], [1, 0], [0, -1], [-1, 0]];

function road(m: Model, mask: number) {
  const asphalt = '#576477';
  const curb = '#c1c5bf';
  const paint = '#fff0b2';
  const junction = sides.filter((_, i) => mask & (1 << i)).length >= 3;
  const half = mask ? 0.23 : 0.34;
  m.add(new THREE.PlaneGeometry(half * 2, 0.46), asphalt, [0, 0.024, 0], [-Math.PI / 2, 0, 0]);
  if (!mask) {
    for (const s of [-1, 1]) {
      m.box(paint, [s * 0.239, 0.026, 0], [0.112, 0.004, 0.032]);
      m.box(chalk, [s * 0.308, 0.026, 0], [0.023, 0.004, 0.392]);
    }
  }
  if (!mask || mask === 5 || mask === 10) {
    m.box(paint, [0, 0.026, 0], [0.032, 0.004, 0.173], 0, [0, mask === 5 ? 0 : Math.PI / 2, 0]);
  }
  sides.forEach(([dx, dz], i) => {
    const turn: XYZ = [0, i * Math.PI / 2, 0];
    if (!(mask & (1 << i))) {
      m.box(curb, [dx * (half + 0.02), 0.019, dz * 0.25], [dx ? 0.46 : 2 * half, 0.038, 0.04], 0, turn);
      return;
    }
    const surface = new THREE.PlaneGeometry(0.46, 0.27).rotateX(-Math.PI / 2);
    m.add(surface, asphalt, [dx * 0.365, 0.024, dz * 0.365], turn);
    for (const s of [-0.25, 0.25]) {
      m.box(curb, [dx * 0.365 + dz * s, 0.019, dz * 0.365 + dx * s], [0.04, 0.038, 0.27], 0, turn);
    }
    // One crossing per stretch of street, even between adjoining junctions.
    if (junction && i < 2) {
      for (let j = -2; j <= 2; j++) {
        m.box(chalk, [dx * 0.334 + dz * j * 0.083, 0.026, dz * 0.334 + dx * j * 0.083],
          [0.047, 0.004, 0.106], 0, turn);
      }
    } else {
      m.box(paint, [dx * 0.33, 0.026, dz * 0.33], [0.032, 0.004, 0.172], 0, turn);
    }
  });
}

function water(m: Model, mask: number) {
  // Shade the shallows by distance from land. Keep shared edges at sea level.
  const surface = new THREE.PlaneGeometry(1, 1, 10, 10).rotateX(-Math.PI / 2);
  const pos = surface.attributes.position;
  const colors = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3);
  const deep = new THREE.Color('#1680b9');
  const foam = new THREE.Color('#b9f8e5');
  const tint = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const edge = Math.max(Math.abs(x), Math.abs(z)) === 0.5;
    const wave = edge ? 0 : Math.sin(i * 7.2);
    const shoreX = mask & (x > 0 ? 2 : 8) ? 1 : 0.5 - Math.abs(x);
    const shoreZ = mask & (z > 0 ? 1 : 4) ? 1 : 0.5 - Math.abs(z);
    const quadrant = x > 0 ? (z > 0 ? 0 : 1) : (z > 0 ? 3 : 2);
    const inlet = mask & (16 << quadrant) ? Math.hypot(0.5 - Math.abs(x), 0.5 - Math.abs(z)) : 1;
    const distance = Math.min(shoreX, shoreZ, inlet);
    const corner = Math.max(0, 0.16 - shoreX - shoreZ) * 0.56;
    pos.setXYZ(i, x * (1 - corner), wave * 0.013, z * (1 - corner));
    tint.set('#33c7d4').lerp(deep, THREE.MathUtils.clamp((distance - 0.1) * 2.8 + wave * 0.13, 0, 1));
    if (distance === 0) tint.copy(foam);
    colors.setXYZ(i, tint.r, tint.g, tint.b);
  }
  m.add(surface, colors, [0, 0.02, 0]);
  sides.forEach(([dx, dz], i) => {
    if (mask & (1 << i)) return;
    const x = dx * 0.43 + dz * 0.19;
    const z = dz * 0.43 - dx * 0.19;
    facet(m, '#c1b69b', [x, 0.029, z], [0.068, 0.042, 0.063]);
    facet(m, '#84948d', [x + dz * 0.083, 0.023, z - dx * 0.083], [0.05, 0.039, 0.047]);
  });
  for (let i = -1; i <= 1; i++) {
    const x = i === 0 ? 0.162 : -0.132 + i * 0.078;
    m.box('#acfcff', [x, 0.035, i * 0.233], [0.177, 0.008, 0.022]);
    m.box('#64dce8', [x + 0.081, 0.035, i * 0.233 + 0.049], [0.093, 0.008, 0.019]);
  }
}

// Four low bits connect like edges. For water, the next four mark inside
// corners where the adjacent cells are water but the diagonal is land.
function connections(tile: Tile, grid: Tile[][]) {
  const [x, z] = tile.position;
  const { type } = tile.terrain;
  const same = (dx: number, dz: number) => grid[z + dz]?.[x + dx]?.terrain.type === type;
  let mask = 0;
  sides.forEach(([dx, dz], i) => {
    if (!same(dx, dz)) return;
    mask |= 1 << i;
    const [nx, nz] = sides[(i + 1) % 4];
    if (type === 'Water' && same(nx, nz) && !same(dx + nx, dz + nz)) mask |= 16 << i;
  });
  return mask;
}

const cache = new Map<string, THREE.BufferGeometry>();

export function terrainGeometry(tile: Tile, grid: Tile[][]) {
  const [x, z] = tile.position;
  const { type } = tile.terrain;
  const owner = type === 'City' ? (tile.terrain as City).owner : null;
  // Stable variations with a bounded cache shared by all board sizes.
  const variant = type === 'Road' || type === 'Water'
    ? connections(tile, grid)
    : ((x * 23 + z * 17 + (x ^ (z * 7)) * 13) % 31) % 3;
  if (type === 'Plain' && variant !== 0) return null;
  const key = `${type}:${variant}:${owner}`;
  let geometry = cache.get(key);
  if (!geometry) {
    const m = new Model();
    switch (type) {
      case 'Forest': forest(m, variant); break;
      case 'Mountain': mountain(m, variant); break;
      case 'City': city(m, variant, owner); break;
      case 'Water': water(m, variant); break;
      case 'Road': road(m, variant); break;
      case 'Plain': wildflowers(m, -0.298, -0.308); break;
    }
    geometry = m.build();
    cache.set(key, geometry);
  }
  return geometry;
}
