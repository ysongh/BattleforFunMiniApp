export type UnitType = 'Infantry' | 'Tank' | 'Artillery' | 'Chopper' | 'Support Truck';
export type TargetAction = 'attack' | 'heal' | 'load' | 'unload' | 'board';
export type TerrainType = 'Plain' | 'Mountain' | 'Forest' | 'City' | 'Road' | 'Water';
export type Player = 'Red' | 'Blue';

export interface Terrain {
  type: TerrainType;
  defenseBonus: number;
  movementCost: number;
  isCity?: boolean;
}

export interface City extends Terrain {
  owner: Player | null;
  captureProgress: number;
}

export interface Unit {
  id: string;
  type: UnitType;
  health: number;
  attack: number;
  defense: number;
  moveRange: number;
  attackRange: number;
  position: [number, number];
  player: Player;
  // Embarked Infantry has no independent tile. Its cooldown stays keyed by ID.
  passenger?: Omit<Unit, 'position' | 'passenger'>;
}

export interface AttackPreview {
  attacker: Unit;
  defender: Unit;
  damage: number;
  counterDamage: number;
  defenderHP: number;
  attackerHP: number;
}

export type BoardTarget =
  | { action: 'attack'; preview: AttackPreview }
  | { action: Exclude<TargetAction, 'attack'> };

export interface Tile {
  position: [number, number];
  terrain: Terrain;
  unit: Unit | null;
}
