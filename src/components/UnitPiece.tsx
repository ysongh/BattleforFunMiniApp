import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { useRef } from 'react';
import type * as THREE from 'three';
import type { Unit } from '../types/game';
import { bases, rotorGeometry, unitGeometry } from './unitModels';

// Keep live pieces and their exit animation at the same height.
export const FIGURE_Y = 0.125;

function Rotor() {
  const rotor = useRef<THREE.Mesh>(null);
  useFrame((_, delta) => {
    if (rotor.current) rotor.current.rotation.y += delta * 18;
  });
  return (
    <mesh ref={rotor} geometry={rotorGeometry} position={[0, 0.649, 0]}>
      <meshPhongMaterial vertexColors />
    </mesh>
  );
}

interface UnitEvents {
  onClick: (e: ThreeEvent<MouseEvent>) => void;
  onPointerOver: (e: ThreeEvent<PointerEvent>) => void;
  onPointerOut: (e: ThreeEvent<PointerEvent>) => void;
}

interface UnitModelProps {
  unit: Unit;
  cooling?: boolean;
  events?: UnitEvents;
}

export function UnitModel({ unit, cooling, events }: UnitModelProps) {
  const brightness = cooling ? 1.05 : 2.2;
  return (
    <group scale={unit.player === 'Red' ? [0.86, 0.86, 0.86] : [-0.86, 0.86, 0.86]}>
      <mesh geometry={unitGeometry(unit.type, unit.player)} {...events}>
        <meshPhongMaterial
          vertexColors
          color={[brightness, brightness, brightness]}
          specular="#535867"
          shininess={26}
        />
      </mesh>
      {unit.type === 'Chopper' && <Rotor />}
    </group>
  );
}

interface UnitPieceProps extends UnitEvents {
  unit: Unit;
  selected: boolean;
  hovered: boolean;
  cooling: boolean;
}

export function UnitPiece({ unit, selected, hovered, cooling, ...events }: UnitPieceProps) {
  const inspect = selected || hovered;
  return (
    <group>
      <group position={[0, 0.074, 0]} scale={[0.9, 0.6, 0.9]}>
        <mesh position={[0, -0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[0.452, 32]} />
          <meshBasicMaterial transparent opacity={0.24} color="#0f172a" depthWrite={false} />
        </mesh>
        {inspect && (
          <mesh rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[0.412, 0.464, 48]} />
            <meshBasicMaterial color={selected ? '#ffdf45' : '#fff'} />
          </mesh>
        )}
        <mesh geometry={bases[unit.player]}>
          <meshBasicMaterial vertexColors />
        </mesh>
      </group>
      <group position={[0, FIGURE_Y, 0]}>
        <UnitModel unit={unit} cooling={cooling} events={events} />
      </group>
    </group>
  );
}
