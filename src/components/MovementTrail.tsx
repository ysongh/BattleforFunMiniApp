import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import * as THREE from 'three';
import { sampleMove, type UnitMove } from '../lib/movement';

// A small pool of puffs emitted at earlier points on the path. Each stays
// at its emission point when the vehicle turns, then expands and disperses.
const offsets = [0, 31, 82, 124, 160, 225, 248, 311];
const lifetime = 352;

// Fade each camera-facing puff to transparent at its perimeter.
const disc = new THREE.CircleGeometry(1, 16);
const colors = new THREE.BufferAttribute(new Float32Array(disc.attributes.position.count * 4), 4);
for (let i = 0; i < colors.count; i++) colors.setXYZW(i, 1, 1, 1, i === 0 ? 1 : 0);
disc.setAttribute('color', colors);

export function MovementTrail({ move }: { move: UnitMove }) {
  const trail = useRef<THREE.Group>(null);
  useFrame(({ camera }) => {
    const now = performance.now();
    const remaining = move.start + move.duration - now;
    trail.current?.children.forEach((child, i) => {
      const puff = child as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
      const elapsed = now - move.start - offsets[i];
      const age = (elapsed % lifetime) / lifetime;
      const pose = sampleMove(move, now - age * lifetime);
      puff.visible = elapsed >= 0 && pose.weight > 0.3;
      if (!puff.visible) return;
      puff.quaternion.copy(camera.quaternion);
      const spread = (i % 2 ? 1 : -1) * (0.10 + 0.10 * age + 0.055 * Math.sin(i * 4));
      puff.position.set(
        pose.x + Math.cos(pose.heading) * spread,
        0.1 + age * 0.19,
        pose.z - Math.sin(pose.heading) * spread,
      );
      puff.scale.setScalar(0.12 + age * 0.22 + 0.035 * Math.cos(i * 5));
      puff.material.opacity = 0.69 * (1 - age) * Math.max(0, Math.min(1, remaining / 130));
    });
  });
  return (
    <group ref={trail}>
      {offsets.map(offset => (
        <mesh key={offset} geometry={disc} visible={false}>
          <meshBasicMaterial color="#ffd298" vertexColors transparent depthWrite={false} />
        </mesh>
      ))}
    </group>
  );
}
