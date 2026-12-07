/**
 * Moto RD — bikes, upgrades and paints. The server owns each account's garage; a run is played (and replayed on the
 * server) with the exact `BikeConfig` the server put on its ticket.
 */
export const BIKE_IDS = ['pasola', 'motor150', 'cross'] as const;
export type BikeId = (typeof BIKE_IDS)[number];

export const PARTS = ['motor', 'suspension', 'gomas'] as const;
export type Part = (typeof PARTS)[number];

export const MAX_LEVEL = 5;

export interface BikeDef {
  id: BikeId;
  name: string;
  description: string;
  /** Coins to buy it (0 = owned from the start). */
  price: number;
  /** Total stars needed before it can be bought. */
  stars: number;
  /** Drive torque on the rear wheel (N·m). */
  torque: number;
  /** Top speed of the rear wheel surface (m/s). */
  topSpeed: number;
  /** Suspension stiffness (N/m) and damping (N·s/m). */
  spring: number;
  damping: number;
  /** Tyre friction coefficient. */
  grip: number;
  /** Lean strength on the ground and in the air (rad/s²). */
  leanGround: number;
  leanAir: number;
  /** Half the wheelbase (m) and wheel radius (m). */
  halfBase: number;
  wheelR: number;
  /** Mass of bike + rider (kg). */
  mass: number;
}

export const BIKES: Record<BikeId, BikeDef> = {
  pasola: {
    id: 'pasola',
    name: 'Pasola',
    description: 'El pasolita de toda la vida: ligera, nerviosa y con más corazón que motor.',
    price: 0,
    stars: 0,
    torque: 380,
    topSpeed: 17,
    spring: 12500,
    damping: 820,
    grip: 1.05,
    leanGround: 9,
    leanAir: 10,
    halfBase: 0.6,
    wheelR: 0.3,
    mass: 125,
  },
  motor150: {
    id: 'motor150',
    name: 'Motor 150',
    description: 'El caballo de batalla del país: más fuerza para las lomas y buena velocidad.',
    price: 600,
    stars: 6,
    torque: 470,
    topSpeed: 21,
    spring: 13500,
    damping: 880,
    grip: 1.1,
    leanGround: 9,
    leanAir: 10,
    halfBase: 0.66,
    wheelR: 0.34,
    mass: 150,
  },
  cross: {
    id: 'cross',
    name: 'Motocross',
    description: 'Para el monte: suspensión larga, gomas de taco y potencia para volar.',
    price: 1600,
    stars: 14,
    torque: 560,
    topSpeed: 24,
    spring: 12000,
    damping: 760,
    grip: 1.25,
    leanGround: 9.5,
    leanAir: 11.5,
    halfBase: 0.7,
    wheelR: 0.37,
    mass: 140,
  },
};

export const PART_INFO: Record<Part, { name: string; description: string }> = {
  motor: { name: 'Motor', description: 'Más fuerza y más velocidad máxima.' },
  suspension: { name: 'Suspensión', description: 'Aterrizajes más suaves y más control en los baches.' },
  gomas: { name: 'Gomas', description: 'Más agarre en lomas, arena y tierra.' },
};

/** Coins for each upgrade level (index 0 → level 1). */
export const UPGRADE_PRICES = [80, 180, 320, 520, 800] as const;

export const PAINTS = [
  { id: 'rojo', name: 'Rojo', color: '#e8364f', price: 0 },
  { id: 'azul', name: 'Azul', color: '#2f6fde', price: 0 },
  { id: 'amarillo', name: 'Amarillo mamey', color: '#ffb020', price: 100 },
  { id: 'verde', name: 'Verde palma', color: '#2fa35b', price: 100 },
  { id: 'negro', name: 'Negro mate', color: '#2a2d36', price: 150 },
  { id: 'blanco', name: 'Blanco perla', color: '#eef1f6', price: 150 },
  { id: 'rosado', name: 'Rosado', color: '#ff6fae', price: 200 },
  { id: 'bandera', name: 'Tricolor', color: '#e8364f', price: 400 },
] as const;
export type PaintId = (typeof PAINTS)[number]['id'];

/** What the physics needs to know about the bike (and what a ticket records). */
export interface BikeConfig {
  bike: BikeId;
  upgrades: Record<Part, number>;
}

export const STOCK_CONFIG: BikeConfig = { bike: 'pasola', upgrades: { motor: 0, suspension: 0, gomas: 0 } };

export interface BikeStats {
  torque: number;
  topSpeed: number;
  spring: number;
  damping: number;
  grip: number;
  leanGround: number;
  leanAir: number;
  halfBase: number;
  wheelR: number;
  mass: number;
}

/** Physics numbers for a bike with its upgrades. Exact arithmetic only (fractions with small denominators). */
export function bikeStats(cfg: BikeConfig): BikeStats {
  const b = BIKES[cfg.bike] ?? BIKES.pasola;
  const m = clampLevel(cfg.upgrades.motor);
  const s = clampLevel(cfg.upgrades.suspension);
  const g = clampLevel(cfg.upgrades.gomas);
  return {
    torque: b.torque * (1 + m * 0.08),
    topSpeed: b.topSpeed * (1 + m * 0.04),
    spring: b.spring * (1 - s * 0.03),
    damping: b.damping * (1 + s * 0.06),
    grip: b.grip * (1 + g * 0.06),
    leanGround: b.leanGround,
    leanAir: b.leanAir * (1 + s * 0.02),
    halfBase: b.halfBase,
    wheelR: b.wheelR,
    mass: b.mass,
  };
}

function clampLevel(n: unknown): number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 ? Math.min(MAX_LEVEL, n) : 0;
}

/** Checks that a config is well formed (server side). */
export function validConfig(c: unknown): c is BikeConfig {
  if (!c || typeof c !== 'object') return false;
  const v = c as BikeConfig;
  return BIKE_IDS.includes(v.bike) && !!v.upgrades && PARTS.every((p) => Number.isInteger(v.upgrades[p]) && v.upgrades[p] >= 0 && v.upgrades[p] <= MAX_LEVEL);
}
