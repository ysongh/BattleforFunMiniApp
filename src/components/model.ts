import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export type XYZ = [number, number, number];

// Bake painted parts into one draw call per miniature.
export class Model {
  private parts: THREE.BufferGeometry[] = [];

  add(shape: THREE.BufferGeometry, color: string | THREE.BufferAttribute, at: XYZ, rotation?: XYZ) {
    if (typeof color === 'string') {
      const rgb = new THREE.Color(color);
      const count = shape.getAttribute('position').count;
      const colors = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
      for (let i = 0; i < count; i++) colors.setXYZ(i, rgb.r, rgb.g, rgb.b);
      shape.setAttribute('color', colors);
    } else {
      shape.setAttribute('color', color);
    }
    const part = shape.index ? shape.toNonIndexed() : shape;
    if (rotation) part.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rotation)));
    part.translate(...at);
    this.parts.push(part);
  }

  box(color: string, at: XYZ, size: XYZ, bevel = 0, rotation?: XYZ) {
    const shape = bevel ? new RoundedBoxGeometry(...size, 1, bevel) : new THREE.BoxGeometry(...size);
    this.add(shape, color, at, rotation);
  }

  drum(color: string, at: XYZ, radius: number, depth: number, rotation?: XYZ, top = radius) {
    this.add(new THREE.CylinderGeometry(top, radius, depth, 16), color, at, rotation);
  }

  oval(color: string, at: XYZ, radii: XYZ) {
    this.add(new THREE.SphereGeometry(1, 16, 12).scale(...radii), color, at);
  }

  build() {
    return mergeGeometries(this.parts);
  }
}
