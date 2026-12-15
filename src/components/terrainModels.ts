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

function tower(m: Model, x: number, z: number, levels: number, wall: string, hipRoof = false) {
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
  m.box(chalk, [x, roof, z], [0.354, 0.042, 0.37]);
  if (hipRoof) {
    m.add(new THREE.ConeGeometry(0.264, 0.176, 4), '#de6c3c', [x, roof + 0.107, z], [0, Math.PI / 4, 0]);
    return;
  }
  m.box(slate, [x, roof + 0.025, z], [0.299, 0.022, 0.313]);
  m.box('#b6c1c7', [x + 0.055, roof + 0.061, z - 0.046], [0.12, 0.055, 0.122]);
  m.drum('#50637a', [x + 0.055, roof + 0.092, z - 0.046], 0.044, 0.011);
  m.box('#91a7b4', [x - 0.076, roof + 0.052, z + 0.084], [0.066, 0.034, 0.087]);
}

function city(m: Model, variant: number) {
  m.box(slate, [0, 0.017, 0], [0.855, 0.034, 0.826], 0.016);
  m.box('#c3b59d', [0, 0.043, 0], [0.842, 0.029, 0.815], 0.012);
  m.box('#dbd7c5', [0, 0.059, 0], [0.772, 0.013, 0.746]);

  const towerX = variant === 1 ? 0.186 : -0.186;
  const floors = variant === 2 ? 3 : 4;
  tower(m, towerX, -0.15, floors, variant === 1 ? '#df9d77' : chalk);
  tower(m, -towerX, 0.102, variant === 1 ? 3 : 2, variant === 0 ? '#e7ab7a' : '#b5d2d7', true);

  // Street-level entrance with a striped awning.
  m.box('#d18756', [towerX, 0.16, 0.144], [0.304, 0.196, 0.218]);
  m.box(glass, [towerX, 0.133, 0.258], [0.219, 0.139, 0.016]);
  m.box(chalk, [towerX, 0.131, 0.271], [0.018, 0.134, 0.013]);
  m.box(slate, [towerX, 0.263, 0.138], [0.319, 0.029, 0.246]);
  for (let i = -2; i <= 2; i++) {
    m.box(i % 2 ? chalk : '#f4a524', [towerX + i * 0.064, 0.226, 0.281], [0.064, 0.039, 0.105], 0, [0.27, 0, 0]);
  }
  broadleaf(m, -towerX * 1.31, 0.307, 0.23);
  broadleaf(m, -towerX, -0.218, variant === 2 ? 0.44 : 0.32);
}

function factory(m: Model, owner: Player) {
  const team = owner === 'Red' ? '#f62941' : '#187aff';
  const steel = '#70879e';
  const charcoal = '#202c40';
  const yellow = '#ffbe26';

  // Concrete apron, production hall and a recessed loading door.
  m.box(charcoal, [0, 0.022, 0], [0.86, 0.044, 0.83], 0.016);
  m.box(team, [0, 0.058, 0], [0.85, 0.04, 0.82], 0.012);
  m.box(steel, [0, 0.078, 0], [0.776, 0.012, 0.746]);
  m.box(slate, [0, 0.205, -0.035], [0.71, 0.25, 0.604]);
  m.box(charcoal, [0, 0.201, 0.271], [0.414, 0.236, 0.03]);
  for (let i = 0; i < 4; i++) {
    m.box(steel, [0, 0.119 + i * 0.046, 0.287], [0.33, 0.036, 0.014]);
  }
  for (const side of [-1, 1]) {
    m.box(yellow, [side * 0.19, 0.194, 0.294], [0.045, 0.22, 0.034]);
    for (const y of [0.14, 0.221]) {
      m.box(charcoal, [side * 0.19, y, 0.312], [0.049, 0.032, 0.006], 0, [0, 0, side * 0.43]);
    }
    m.box(yellow, [side * 0.19, 0.087, 0.342], [0.036, 0.006, 0.074]);
    m.box(team, [side * 0.285, 0.206, 0.271], [0.13, 0.245, 0.03]);
    m.box('#68d3e9', [side * 0.356, 0.239, -0.035], [0.012, 0.083, 0.544]);
    for (const z of [-0.305, -0.128, 0.049, 0.226]) {
      m.box(charcoal, [side * 0.358, 0.205, z], [0.032, 0.252, 0.031]);
    }
  }

  // Striped stacks stand clear of the roof, even when the tile is occupied.
  for (const [x, top] of [[-0.257, 0.838], [-0.068, 0.704]]) {
    m.drum(charcoal, [x, 0.354, -0.235], 0.094, 0.078);
    m.drum(steel, [x, (top + 0.352) / 2, -0.235], 0.084, top - 0.352, undefined, 0.061);
    for (let i = 0; i < 4; i++) {
      m.drum(i % 2 ? team : chalk, [x, top - 0.068 - i * 0.07, -0.235], 0.072 + i * 0.003, 0.07);
    }
    m.drum(charcoal, [x, top - 0.017, -0.235], 0.083, 0.036);
    m.drum('#0b1121', [x, top + 0.003, -0.235], 0.055, 0.006);
  }

  // Sawtooth skylights on one roof, a large gear visible from above on the other.
  m.box(charcoal, [0, 0.335, 0.067], [0.75, 0.042, 0.444]);
  const profile = new THREE.Shape();
  profile.moveTo(0, 0);
  profile.lineTo(0.18, 0);
  profile.lineTo(0.18, 0.087);
  profile.closePath();
  for (const z of [-0.145, 0.066]) {
    const skylight = new THREE.ExtrudeGeometry(profile, { depth: 0.33, bevelEnabled: false });
    m.add(skylight, steel, [-0.043, 0.351, z], [0, -Math.PI / 2, 0]);
    m.box('#66ceed', [-0.208, 0.399, z + 0.183], [0.289, 0.072, 0.014]);
    m.box('#bbced9', [-0.208, 0.407, z + 0.09], [0.342, 0.029, 0.217], 0, [-0.43, 0, 0]);
  }
  m.box(team, [0.167, 0.387, 0.067], [0.422, 0.088, 0.444], 0.017);
  m.add(new THREE.RingGeometry(0.054, 0.13, 32), '#ffffff', [0.167, 0.433, 0.067], [-Math.PI / 2, 0, 0]);
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    const tooth = new THREE.PlaneGeometry(0.066, 0.063).rotateX(-Math.PI / 2);
    m.add(tooth, '#ffffff', [0.167 + Math.cos(a) * 0.143, 0.433, 0.067 + Math.sin(a) * 0.143], [0, -a, 0]);
  }

  m.drum(charcoal, [0.074, 0.59, -0.239], 0.019, 0.538);
  m.box(team, [0.226, 0.743, -0.239], [0.304, 0.19, 0.03], 0, [-0.36, 0, 0]);
  m.box(chalk, [0.124, 0.743, -0.239], [0.031, 0.192, 0.036], 0, [-0.36, 0, 0]);
  facet(m, yellow, [0.074, 0.861, -0.239], [0.032, 0.032, 0.032]);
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
  const key = owner ? `Factory:${owner}` : `${type}:${variant}`;
  let geometry = cache.get(key);
  if (!geometry) {
    const m = new Model();
    switch (type) {
      case 'Forest': forest(m, variant); break;
      case 'Mountain': mountain(m, variant); break;
      case 'City':
        if (owner) factory(m, owner);
        else city(m, variant);
        break;
      case 'Water': water(m, variant); break;
      case 'Road': road(m, variant); break;
      case 'Plain': wildflowers(m, -0.298, -0.308); break;
    }
    geometry = m.build();
    cache.set(key, geometry);
  }
  return geometry;
}
