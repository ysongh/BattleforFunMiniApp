import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Player, UnitType } from '../types/game';
import { Model, type XYZ } from './model';

const paints = {
  Red: { body: '#ff3347', trim: '#ff7160', shade: '#aa1339' },
  Blue: { body: '#2584ff', trim: '#53c3ff', shade: '#1242af' },
};
type Paint = (typeof paints)[Player];

const rubber = '#131b2e';
const graphite = '#2b384e';
const steel = '#637592';
const white = '#fff6e5';
const gold = '#ffb629';
const glass = '#38e6ff';
const axle: XYZ = [Math.PI / 2, 0, 0];
const horizontal: XYZ = [0, 0, -Math.PI / 2];

function leg(m: Model, paint: Paint, s: number) {
  m.box(rubber, [s * 0.102, 0.06, s * 0.05 + 0.025], [0.155, 0.12, 0.2], 0.035);
  m.box(paint.shade, [s * 0.09, 0.156, s * 0.042], [0.13, 0.17, 0.135], 0.03, [0, 0, s * 0.17]);
  m.box(paint.body, [s * 0.097, 0.147, s * 0.045 + 0.059], [0.11, 0.083, 0.047], 0.018);
}

function infantry(paint: Paint, moving: boolean) {
  const m = new Model();
  if (!moving) for (const side of [-1, 1]) leg(m, paint, side);
  m.box(graphite, [0, 0.325, -0.135], [0.25, 0.26, 0.16], 0.04);
  m.box(paint.body, [0, 0.32, 0], [0.304, 0.241, 0.216], 0.055);
  m.box(rubber, [0, 0.238, 0], [0.327, 0.056, 0.234], 0.019);
  m.box(gold, [0, 0.238, 0.119], [0.07, 0.048, 0.02], 0.008);
  m.drum(paint.shade, [0, 0.438, 0], 0.156, 0.062);
  for (const s of [-1, 1]) {
    m.oval(paint.body, [s * 0.179, 0.355, 0.026], [0.078, 0.09, 0.09]);
    m.box(paint.trim, [s * 0.173, 0.329, 0.104], [0.122, 0.116, 0.163], 0.04, [-0.28, 0, 0]);
  }

  // Held diagonally across the chest so both hands read at board scale.
  m.box(graphite, [0.016, 0.35, 0.214], [0.392, 0.102, 0.097], 0.018, [0, 0, 0.13]);
  m.box(gold, [0.018, 0.354, 0.264], [0.092, 0.033, 0.008], 0, [0, 0, 0.13]);
  m.drum(rubber, [0.265, 0.383, 0.214], 0.037, 0.144, [0, 0, -1.44]);
  m.drum(steel, [0.33, 0.392, 0.214], 0.052, 0.066, [0, 0, -1.44]);
  for (const s of [-1, 1]) {
    m.box(rubber, [s * 0.128, 0.318 + s * 0.016, 0.223], [0.096, 0.09, 0.105], 0.033);
  }
  return mergeGeometries([m.build(), infantryHelmet(paint)]);
}

function infantryHelmet(paint: Paint) {
  // Oversized helmet with a racing stripe, ear guards and a wraparound visor.
  const head = new Model();
  head.box(rubber, [0, 0.555, 0.021], [0.387, 0.217, 0.354], 0.085);
  head.box('#0674a9', [0, 0.56, 0.16], [0.344, 0.126, 0.115], 0.052);
  head.box(glass, [0, 0.575, 0.17], [0.33, 0.078, 0.1], 0.033);
  head.box(white, [-0.086, 0.59, 0.22], [0.075, 0.017, 0.006], 0.003);
  head.add(new THREE.SphereGeometry(1, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2)
    .scale(0.24, 0.172, 0.23), paint.body, [0, 0.623, 0]);
  head.add(new THREE.SphereGeometry(1, 24, 2, 0, Math.PI, Math.PI / 2 - 0.126, 0.252)
    .rotateZ(Math.PI / 2).rotateX(-Math.PI / 2).scale(0.244, 0.175, 0.234), white, [0, 0.623, 0]);
  head.box(paint.shade, [0, 0.626, 0.153], [0.43, 0.045, 0.18], 0.022);
  for (const s of [-1, 1]) {
    head.box(paint.shade, [s * 0.202, 0.546, 0.019], [0.064, 0.132, 0.146], 0.03);
    head.box(paint.trim, [s * 0.235, 0.548, 0.019], [0.02, 0.076, 0.078], 0.01);
  }

  return head.build().translate(0, -0.53, 0).rotateX(-0.29).translate(0, 0.53, 0);
}

export const hubPositions = [-2, -1, 0, 1, 2].map(i => i * 0.119 - 0.025);

function tankHubs(m: Model, x: number) {
  for (const s of [-1, 1]) {
    m.drum(steel, [x, 0.102, s * 0.297], 0.056, 0.018, axle);
    m.drum(graphite, [x, 0.102, s * 0.308], 0.035, 0.015, axle);
    m.box(steel, [x, 0.102, s * 0.316], [0.057, 0.012, 0.004]);
  }
}

function tank(paint: Paint, moving: boolean) {
  const m = new Model();
  if (!moving) for (const x of hubPositions) tankHubs(m, x);
  // Two independent track silhouettes with inset hubs and broad fenders.
  for (const s of [-1, 1]) {
    m.box(rubber, [-0.025, 0.108, s * 0.224], [0.684, 0.212, 0.153], 0.075);
    for (const end of [-1, 1]) {
      for (const h of [0.073, 0.121, 0.169]) {
        m.box(graphite, [end * 0.338 - 0.025, h, s * 0.224], [0.022, 0.022, 0.135]);
      }
    }
    m.box(paint.shade, [-0.03, 0.22, s * 0.222], [0.687, 0.072, 0.174], 0.022);
    m.box(paint.body, [-0.037, 0.252, s * 0.22], [0.658, 0.052, 0.167], 0.02);
    m.box(white, [0.163, 0.28, s * 0.228], [0.062, 0.009, 0.144]);
    m.box(gold, [0.307, 0.227, s * 0.223], [0.041, 0.05, 0.096], 0.013);
  }
  m.box(paint.shade, [-0.014, 0.174, 0], [0.609, 0.162, 0.365], 0.048);
  m.box(paint.body, [-0.023, 0.261, 0], [0.625, 0.135, 0.409], 0.052);
  m.box(paint.trim, [0.243, 0.243, 0], [0.148, 0.088, 0.333], 0.024, [0, 0, -0.47]);
  for (let i = 0; i < 3; i++) {
    m.box(graphite, [-0.301 + i * 0.029, 0.326, 0], [0.017, 0.01, 0.205]);
  }
  m.drum(graphite, [-0.04, 0.333, 0], 0.177, 0.058);
  m.box(paint.body, [-0.052, 0.418, 0], [0.407, 0.184, 0.361], 0.081);
  m.add(new RoundedBoxGeometry(0.41, 0.191, 0.368, 1, 0.081).scale(0.15, 1, 1),
    white, [0.02, 0.418, 0]);
  m.drum(paint.shade, [-0.116, 0.513, -0.017], 0.085, 0.032);
  m.drum(paint.trim, [-0.116, 0.532, -0.017], 0.069, 0.015);
  m.box(graphite, [-0.119, 0.546, -0.017], [0.031, 0.017, 0.08], 0.008);
  m.drum(paint.shade, [0.148, 0.422, 0], 0.085, 0.117, horizontal);
  m.drum(graphite, [0.337, 0.422, 0], 0.046, 0.29, horizontal);
  m.drum(paint.trim, [0.426, 0.422, 0], 0.05, 0.042, horizontal);
  m.drum(rubber, [0.5, 0.422, 0], 0.066, 0.11, horizontal);
  m.drum(steel, [0.557, 0.422, 0], 0.045, 0.009, horizontal);
  m.drum(rubber, [0.562, 0.422, 0], 0.032, 0.01, horizontal);
  return m.build();
}

function artilleryWheels(m: Model, paint: Paint) {
  for (const s of [-1, 1]) {
    m.drum(rubber, [0, 0.188, s * 0.245], 0.186, 0.128, axle);
    m.drum(paint.body, [0, 0.188, s * 0.312], 0.131, 0.033, axle);
    m.drum(paint.shade, [0, 0.188, s * 0.331], 0.092, 0.017, axle);
    m.drum(gold, [0, 0.188, s * 0.344], 0.049, 0.025, axle);
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      m.box(graphite, [0.181 * Math.cos(a), 0.188 + 0.181 * Math.sin(a), s * 0.245],
        [0.017, 0.043, 0.133], 0, [0, 0, a]);
    }
  }
}

function artillery(paint: Paint, moving: boolean) {
  const m = new Model();
  if (!moving) artilleryWheels(m, paint);
  // A wide split carriage, two large wheels and angled side plates.
  m.box(graphite, [0, 0.18, 0], [0.375, 0.113, 0.37], 0.037);
  for (const s of [-1, 1]) {
    m.box(paint.shade, [-0.198, 0.123, s * 0.144], [0.417, 0.098, 0.085], 0.015, [0, s * 0.398, 0.35]);
    m.box(graphite, [-0.377, 0.044, s * 0.222], [0.119, 0.088, 0.147], 0.02);
    m.box(paint.body, [0.064, 0.33, s * 0.163], [0.231, 0.347, 0.1], 0.032, [0, 0, 0.35]);
    m.box(white, [0.03, 0.428, s * 0.163], [0.234, 0.041, 0.104], 0.011, [0, 0, 0.35]);
  }

  const angle = 0.88;
  function band(color: string, offset: number, radius: number, depth: number) {
    m.drum(color, [offset * Math.cos(angle) - 0.06, 0.345 + offset * Math.sin(angle), 0],
      radius, depth, [0, 0, angle - Math.PI / 2]);
  }
  band(graphite, -0.064, 0.131, 0.236);
  band(paint.body, 0.11, 0.126, 0.253);
  band(paint.trim, 0.221, 0.131, 0.055);
  band(graphite, 0.367, 0.077, 0.286);
  band(gold, 0.433, 0.081, 0.05);
  band(rubber, 0.547, 0.112, 0.145);
  band(steel, 0.607, 0.114, 0.034);
  band(rubber, 0.624, 0.078, 0.009);
  return m.build();
}

export const truckAxles = [-0.242, 0.253];
export const truckWheelRadius = 0.135;

function truckWheels(m: Model, x: number) {
  const y = truckWheelRadius;
  for (const s of [-1, 1]) {
    m.drum(rubber, [x, y, s * 0.216], y, 0.124, axle);
    m.drum(steel, [x, y, s * 0.281], 0.083, 0.016, axle);
    m.drum(graphite, [x, y, s * 0.292], 0.057, 0.012, axle);
    m.box(gold, [x, y, s * 0.3], [0.078, 0.024, 0.009]);
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6;
      m.box(graphite, [x + 0.131 * Math.cos(a), y + 0.131 * Math.sin(a), s * 0.216],
        [0.014, 0.033, 0.125], 0, [0, 0, a]);
    }
  }
}

function supportTruck(paint: Paint, moving: boolean, loaded: boolean) {
  const m = new Model();
  if (!moving) for (const x of truckAxles) truckWheels(m, x);
  m.box(graphite, [0, 0.163, 0], [0.789, 0.123, 0.362], 0.035);
  m.box(paint.shade, [0, 0.237, 0], [0.784, 0.111, 0.432], 0.03);

  // Cab, wraparound glass, visor, amber beacon and bumper.
  m.box(paint.body, [0.231, 0.31, 0], [0.33, 0.159, 0.442], 0.04);
  m.box('#152f50', [0.213, 0.43, 0], [0.309, 0.169, 0.424], 0.048);
  m.box('#38d9ef', [0.35, 0.437, 0], [0.05, 0.104, 0.362], 0.019, [0, 0, 0.16]);
  m.box(paint.body, [0.203, 0.515, 0], [0.316, 0.056, 0.456], 0.024);
  m.box(steel, [0.181, 0.55, 0], [0.077, 0.025, 0.239], 0.009);
  m.box(gold, [0.181, 0.576, 0], [0.067, 0.045, 0.198], 0.019);
  m.box(rubber, [0.394, 0.298, 0], [0.028, 0.103, 0.205], 0.011);
  for (const y of [0.277, 0.314]) m.box(steel, [0.408, y, 0], [0.01, 0.014, 0.166]);
  m.box(graphite, [0.399, 0.197, 0], [0.062, 0.07, 0.47], 0.02);

  // Utility box with a high-contrast roof emblem and matching side panels.
  m.box(paint.body, [-0.183, 0.406, 0], [0.436, 0.334, 0.48], 0.036);
  m.box(white, [-0.183, 0.578, 0], [0.414, 0.035, 0.46], 0.017);
  const green = '#009856';
  for (const s of [-1, 1]) {
    m.box('#29b8dc', [0.22, 0.444, s * 0.209], [0.178, 0.087, 0.017], 0.008);
    m.box(paint.trim, [0.121, 0.433, s * 0.21], [0.025, 0.132, 0.026]);
    m.box('#fff09e', [0.396, 0.314, s * 0.151], [0.027, 0.058, 0.079], 0.011);
    m.box(white, [-0.18, 0.425, s * 0.24], [0.361, 0.148, 0.018], 0.009);
    m.box(green, [-0.18, 0.425, s * 0.253], [0.118, 0.043, 0.012]);
    m.box(green, [-0.18, 0.425, s * 0.253], [0.043, 0.119, 0.012]);
    m.box('#ffd780', [-0.402, 0.31, s * 0.189], [0.017, 0.07, 0.05]);
  }
  if (loaded) {
    // Show the same Infantry helmet through a hatch, including while driving.
    m.drum(graphite, [-0.183, 0.602, 0], 0.195, 0.036);
    m.drum(rubber, [-0.183, 0.624, 0], 0.165, 0.016);
    const rider = infantryHelmet(paint).scale(0.72, 0.72, 0.72).rotateY(1.15).translate(-0.183, 0.268, 0);
    return mergeGeometries([m.build(), rider]);
  }

  const wrench = new THREE.Shape();
  wrench.moveTo(-0.034, -0.089);
  wrench.lineTo(-0.034, 0.039);
  wrench.absarc(0, 0.127, 0.095, -1.94, -4.24, true);
  wrench.lineTo(-0.04, 0.112);
  wrench.lineTo(0, 0.092);
  wrench.lineTo(0.04, 0.112);
  wrench.absarc(0, 0.127, 0.095, 1.10, -1.20, true);
  wrench.lineTo(0.034, -0.089);
  wrench.absarc(0, -0.143, 0.064, 1.01, -4.15, true);
  wrench.closePath();
  const hole = new THREE.Path();
  hole.absarc(0, -0.143, 0.026, 0, 2 * Math.PI);
  wrench.holes.push(hole);
  const emblem = new THREE.ExtrudeGeometry(wrench, { depth: 0.008, bevelEnabled: false, curveSegments: 8 });
  m.add(emblem.rotateZ(-0.65).rotateX(-Math.PI / 2), green, [-0.183, 0.595, 0]);
  return m.build();
}

const truckAxle = new Model();
truckWheels(truckAxle, 0);
export const truckWheelGeometry = truckAxle.build().translate(0, -truckWheelRadius, 0);

function chopper(paint: Paint) {
  const m = new Model();
  m.box(paint.shade, [-0.253, 0.425, 0], [0.437, 0.076, 0.085], 0.021, [0, 0, -0.19]);
  m.box(paint.body, [-0.436, 0.508, 0], [0.097, 0.207, 0.054], 0.021, [0, 0, 0.28]);
  m.drum(graphite, [-0.438, 0.478, 0.043], 0.039, 0.047, axle);
  for (const a of [-0.55, Math.PI / 2 - 0.55]) {
    m.box(rubber, [-0.438, 0.478, 0.072], [0.194, 0.026, 0.012], 0, [0, 0, a]);
  }
  m.oval(paint.body, [0.071, 0.391, 0], [0.285, 0.189, 0.18]);
  m.oval('#12365e', [0.199, 0.415, 0], [0.183, 0.147, 0.168]);
  for (const s of [-1, 1]) {
    const start = Math.PI + (s === 1 ? 0.065 : -1.44);
    m.add(new THREE.SphereGeometry(1, 12, 10, start, 1.375, 0.33, 1.35)
      .scale(0.191, 0.154, 0.174), '#22bdee', [0.199, 0.415, 0]);
    m.add(new THREE.SphereGeometry(1, 12, 3, start, 1.375, 0.42, 0.4)
      .scale(0.194, 0.157, 0.177), '#95faff', [0.199, 0.415, 0]);
    m.box(white, [-0.033, 0.396, s * 0.16], [0.044, 0.124, 0.024], 0.011);
    m.box(graphite, [0.057, 0.146, s * 0.151], [0.438, 0.04, 0.039], 0.019);
    for (const x of [-0.05, 0.18]) {
      m.box(steel, [x, 0.217, s * 0.122], [0.034, 0.149, 0.032], 0, [-s * 0.49, 0, 0]);
    }
  }
  m.drum(graphite, [0, 0.582, 0], 0.045, 0.133);
  return m.build();
}

function rotor() {
  const m = new Model();
  for (const a of [0, Math.PI / 2]) {
    m.box(rubber, [0, 0, 0], [0.91, 0.016, 0.051], 0, [0, a, 0]);
    for (const s of [-1, 1]) {
      m.box(gold, [s * 0.425 * Math.cos(a), 0, s * 0.425 * Math.sin(a)], [0.056, 0.019, 0.053]);
    }
  }
  m.drum(steel, [0, 0.008, 0], 0.062, 0.051);
  return m.build();
}

const builders = { Infantry: infantry, Tank: tank, Artillery: artillery, Chopper: chopper, 'Support Truck': supportTruck };
const geometries = new Map<string, THREE.BufferGeometry>();

// Stationary miniatures keep a single mesh. Only moving pieces have joints.
export function unitGeometry(type: UnitType, player: Player, moving = false, loaded = false) {
  const articulated = moving && type !== 'Chopper';
  const key = player + type + articulated + loaded;
  let geometry = geometries.get(key);
  if (!geometry) {
    geometry = builders[type](paints[player], articulated, loaded);
    geometries.set(key, geometry);
  }
  return geometry;
}

function joints(paint: Paint) {
  const legs = [-1, 1].map(s => {
    const m = new Model();
    leg(m, paint, s);
    return m.build().translate(0, -0.22, 0);
  });
  const wheels = new Model();
  artilleryWheels(wheels, paint);
  return { legs, wheels: wheels.build().translate(0, -0.188, 0) };
}

const hubs = new Model();
tankHubs(hubs, 0);
export const hubGeometry = hubs.build().translate(0, -0.102, 0);
export const movingParts = { Red: joints(paints.Red), Blue: joints(paints.Blue) };
export const rotorGeometry = rotor();

function base(paint: Paint) {
  const m = new Model();
  m.drum(rubber, [0, 0.025, 0], 0.414, 0.05, undefined, 0.409);
  m.drum(paint.body, [0, 0.057, 0], 0.401, 0.038, undefined, 0.384);
  m.drum('#41536c', [0, 0.077, 0], 0.345, 0.016, undefined, 0.336);
  const geometry = m.build();
  // Shade the center of the platform to ground the feet and wheels.
  const positions = geometry.getAttribute('position');
  const colors = geometry.getAttribute('color');
  const shadow = new THREE.Color('#080e1a');
  for (let i = 0; i < positions.count; i++) {
    if (positions.getX(i) === 0 && positions.getZ(i) === 0) {
      colors.setXYZ(i, shadow.r, shadow.g, shadow.b);
    }
  }
  return geometry;
}

export const bases = { Red: base(paints.Red), Blue: base(paints.Blue) };
