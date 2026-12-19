import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { useLayoutEffect, useRef } from 'react';
import type * as THREE from 'three';
import { sampleMove, type UnitMove } from '../lib/movement';
import type { TargetAction, Unit } from '../types/game';
import { bases, hubGeometry, hubPositions, movingParts, rotorGeometry, truckAxles, truckWheelGeometry, truckWheelRadius, unitGeometry } from './unitModels';

export const FIGURE_Y = 0.125;
export const targetColors: Record<TargetAction, string> = {
  attack: '#ff173b', heal: '#00dc80', load: '#ac55ff', unload: '#ac55ff', board: '#ac55ff',
};
const SCALE = 0.86;
const restAngle = { Infantry: 0.46, Tank: -0.54, Artillery: -0.29, Chopper: -0.4, 'Support Truck': -0.56 };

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

function Paint({ cooling, targetAction }: { cooling?: boolean; targetAction?: TargetAction }) {
  const brightness = cooling ? 1.05 : 2.2;
  return (
    <meshPhongMaterial
      vertexColors color={[brightness, brightness, brightness]} specular="#535867" shininess={26}
      emissive={targetAction ? targetColors[targetAction] : '#000000'} emissiveIntensity={0.11}
    />
  );
}

interface UnitModelProps {
  unit: Unit;
  cooling?: boolean;
  targetAction?: TargetAction;
  events?: UnitEvents;
  move?: UnitMove;
}

export function UnitModel({ unit, cooling, targetAction, events, move }: UnitModelProps) {
  const { type, player } = unit;
  const mirror = player === 'Red' ? 1 : -1;
  const figure = useRef<THREE.Group>(null);
  const joints = useRef<THREE.Group>(null);
  const parts = movingParts[player];

  useLayoutEffect(() => {
    if (!move && figure.current) {
      figure.current.position.y = 0;
      figure.current.rotation.set(0, 0, 0);
    }
  }, [move]);

  useFrame(() => {
    const body = figure.current;
    if (!move || !body) return;
    const { distance, heading, turn, weight } = sampleMove(move, performance.now());
    // Infantry face +Z in model space. Vehicles face +X before team mirroring.
    const rest = mirror * (restAngle[type] + (type === 'Infantry' ? 0 : Math.PI / 2));
    const yaw = Math.atan2(Math.sin(heading - rest), Math.cos(heading - rest)) * weight;
    body.rotation.set(0, yaw, 0, 'YXZ');

    if (type === 'Chopper') {
      body.position.y = weight * (0.36 + Math.sin(distance * Math.PI) * 0.04);
      body.rotation.x = weight * 0.14;
      body.rotation.z = -turn * 5;
    } else if (type === 'Infantry') {
      const stride = Math.sin(distance * Math.PI * 3) * weight;
      body.position.y = Math.abs(stride) * 0.04;
      body.rotation.z = stride * 0.07;
      body.rotation.x = weight * 0.09;
      joints.current?.children.forEach((leg, i) => {
        const swing = i === 0 ? stride : -stride;
        leg.rotation.x = swing * 0.68;
        leg.position.y = 0.22 + Math.max(0, swing) * 0.05;
      });
    } else {
      const radius = type === 'Support Truck' ? truckWheelRadius : type === 'Tank' ? 0.102 : 0.188;
      body.rotation.x = Math.sin(distance * Math.PI * 4) * weight * 0.035;
      for (const wheel of joints.current?.children ?? []) {
        wheel.rotation.z = -distance / (radius * SCALE);
      }
    }
  });

  return (
    <group ref={figure}>
      <group scale={[mirror * SCALE, SCALE, SCALE]}>
        <group rotation-y={restAngle[type]}>
          <mesh geometry={unitGeometry(type, player, !!move, !!unit.passenger)} {...events}>
            <Paint cooling={cooling} targetAction={targetAction} />
          </mesh>
          {move && (
            <group ref={joints}>
              {type === 'Infantry' && parts.legs.map(leg => (
                <mesh key={leg.uuid} geometry={leg} position-y={0.22}><Paint cooling={cooling} targetAction={targetAction} /></mesh>
              ))}
              {type === 'Artillery' && (
                <mesh geometry={parts.wheels} position-y={0.188}><Paint cooling={cooling} targetAction={targetAction} /></mesh>
              )}
              {type === 'Support Truck' && truckAxles.map(x => (
                <mesh key={x} geometry={truckWheelGeometry} position={[x, truckWheelRadius, 0]}>
                  <Paint cooling={cooling} targetAction={targetAction} />
                </mesh>
              ))}
              {type === 'Tank' && hubPositions.map(x => (
                <mesh key={x} geometry={hubGeometry} position={[x, 0.102, 0]}><Paint cooling={cooling} targetAction={targetAction} /></mesh>
              ))}
            </group>
          )}
        </group>
        {type === 'Chopper' && <Rotor />}
      </group>
    </group>
  );
}

interface UnitPieceProps extends UnitEvents {
  unit: Unit;
  boarding?: boolean;
  selected: boolean;
  targetAction?: TargetAction;
  hovered: boolean;
  cooling: boolean;
  move?: UnitMove;
}

export function UnitPiece({ unit, selected, targetAction, hovered, cooling, move, boarding, ...events }: UnitPieceProps) {
  const piece = useRef<THREE.Group>(null);
  const inspect = !move && (selected || hovered);

  useLayoutEffect(() => {
    if (!move) piece.current?.position.set(0, 0, 0);
  }, [move]);

  useFrame(() => {
    if (!move || !piece.current) return;
    const { x, z, distance } = sampleMove(move, performance.now());
    // The piece lives under its destination tile from the moment the move commits.
    piece.current.position.set(x - unit.position[0], 0, z - unit.position[1]);
    // Tuck the passenger into the truck as the two bases meet.
    if (boarding) piece.current.scale.setScalar(Math.min(1, (move.path.length - 1 - distance) * 1.6));
  });

  return (
    <group ref={piece}>
      <group position={[0, 0.074, 0]} scale={[0.9, 0.6, 0.9]}>
        <mesh position={[0, -0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[0.452, 32]} />
          <meshBasicMaterial transparent opacity={0.24} color="#0f172a" depthWrite={false} />
        </mesh>
        {(inspect || targetAction) && (
          <mesh rotation={[-Math.PI / 2, 0, 0]} position-y={0.02}>
            <ringGeometry args={[0.412, targetAction ? 0.52 : 0.464, 48]} />
            <meshBasicMaterial color={targetAction ? targetColors[targetAction] : selected ? '#ffdf45' : '#fff'} />
          </mesh>
        )}
        {targetAction && (
          <mesh rotation={[-Math.PI / 2, 0, 0]} position-y={0.021}>
            <ringGeometry args={[0.49, 0.525, 48]} />
            <meshBasicMaterial color="#fff7f1" />
          </mesh>
        )}
        <mesh geometry={bases[unit.player]}>
          <meshBasicMaterial vertexColors />
        </mesh>
      </group>
      <group position={[0, FIGURE_Y, 0]}>
        <UnitModel
          unit={unit} move={move} cooling={cooling && !move} targetAction={targetAction}
          events={move && !targetAction ? undefined : events}
        />
      </group>
    </group>
  );
}
