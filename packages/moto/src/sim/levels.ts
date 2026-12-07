import { Terrain, TerrainBuilder } from './terrain.ts';

export type ThemeId = 'malecon' | 'jarabacoa' | 'samana' | 'bani' | 'constanza' | 'santiago' | 'barahona' | 'pico';

export interface LevelDef {
  id: string;
  /** Number shown to players (1-based). */
  n: number;
  name: string;
  place: string;
  blurb: string;
  theme: ThemeId;
  /** Tyre grip on this ground (sand < 1). */
  grip: number;
  /** Total stars needed to unlock. */
  unlock: number;
  /** Time limits (seconds) for 2 and 3 stars. Finishing gives 1 star. */
  stars: [two: number, three: number];
  build: (b: TerrainBuilder) => void;
}

/**
 * The eight routes of Moto RD, each in a real Dominican place. Shapes are built from features so they are easy to
 * tune; star times come from test drives (see test/levels.test.ts) with a margin for players.
 */
export const LEVELS: readonly LevelDef[] = [
  {
    id: 'malecon',
    n: 1,
    name: 'El Malecón',
    place: 'Santo Domingo',
    blurb: 'Brisa del Caribe, palmeras y las primeras rampitas para calentar el motor.',
    theme: 'malecon',
    grip: 1,
    unlock: 0,
    stars: [34, 28],
    build: (b) => {
      b.flat(18).sign('¡Dale!').flat(10).bumps(12, 0.25).coinRow(5, 2, 2.5).flat(16);
      b.kicker(7, 1.2).coinArc(4, 9, 1.2).flat(18).hills(2, 14, 1.6).coinRow(4, 2, 3).flat(12);
      b.tabletop(2, 9, 8, 10).flat(14).coinRow(6, 1, 2.2).bumps(16, 0.3).flat(10);
      b.kicker(8, 1.8).coinArc(5, 12, 1.8).flat(20).hills(3, 12, 1.2).flat(12);
      b.slope(14, 3).flat(6).kicker(6, 1).flat(4).slope(14, -4).coinRow(5, 1, 2.5).flat(20);
      b.kicker(9, 2.2).coinArc(5, 14, 2.4).flat(24).sign('Meta').finishLine().flat(30);
    },
  },
  {
    id: 'jarabacoa',
    n: 2,
    name: 'Lomas de Jarabacoa',
    place: 'La Vega',
    blurb: 'Pinos, ríos y lomas que suben y bajan sin parar. Inclínate para no voltearte.',
    theme: 'jarabacoa',
    grip: 1,
    unlock: 1,
    stars: [53, 43],
    build: (b) => {
      b.flat(16).sign('Jarabacoa').hills(3, 18, 2.5).coinRow(6, 2, 4).flat(8);
      b.slope(20, 5).hills(2, 16, 2).slope(18, -6).coinRow(5, 0, 3).flat(10);
      b.kicker(8, 1.8).coinArc(5, 13, 2).flat(14).dips(2, 14, 2.5).hills(2, 12, 2).flat(8);
      b.slope(16, 6).flat(8).kicker(6, 1.4).slope(20, -8).coinRow(6, 0, 3).flat(10);
      b.hills(4, 11, 1.8).bumps(14, 0.35).flat(8).tabletop(2.4, 10, 10, 12).flat(12);
      b.slope(24, 7).coinRow(5, 0, 4).flat(6).slope(22, -7).flat(14).sign('Meta').finishLine().flat(30);
    },
  },
  {
    id: 'samana',
    n: 3,
    name: 'Playas de Samaná',
    place: 'Samaná',
    blurb: 'Cocoteros y arena: la goma patina, así que acelera con cariño y vuela sobre las dunas.',
    theme: 'samana',
    grip: 0.85,
    unlock: 3,
    stars: [45, 37],
    build: (b) => {
      b.flat(16).sign('Samaná').hills(2, 20, 2).flat(8).kicker(8, 1.6).coinArc(4, 12, 2).flat(14);
      b.hills(3, 16, 2.4).coinRow(6, 2, 4).flat(6).tabletop(2.6, 10, 12, 12).coinRow(4, -18, 3, 4).flat(10);
      b.dips(2, 18, 2).flat(8).kicker(9, 2.4).coinArc(6, 16, 3).flat(18).bumps(16, 0.35).flat(10);
      b.slope(18, 4).flat(4).kicker(7, 1.6, 5.6).flat(6).hills(2, 14, 1.8).coinRow(5, 1, 3).flat(12);
      b.kicker(10, 2.8).coinArc(6, 18, 3.2).flat(24).hills(2, 16, 2).flat(12).sign('Meta').finishLine().flat(30);
    },
  },
  {
    id: 'bani',
    n: 4,
    name: 'Dunas de Baní',
    place: 'Peravia',
    blurb: 'Las dunas más grandes del Caribe: rampas de arena para mortales de película.',
    theme: 'bani',
    grip: 0.8,
    unlock: 5,
    stars: [52, 42],
    build: (b) => {
      b.flat(16).sign('Baní').hills(2, 24, 4).coinRow(5, 4, 4, 1.5).flat(8);
      b.kicker(10, 3).coinArc(6, 18, 3.5).flat(20).hills(2, 22, 3.5).flat(6);
      b.tabletop(4, 14, 14, 16).coinRow(5, -30, 3, 5.2).flat(10).dips(2, 20, 3).flat(8);
      b.kicker(11, 3.6).coinArc(7, 22, 4).flat(26).hills(3, 18, 3).coinRow(6, 2, 4).flat(10);
      b.slope(20, 5).kicker(8, 2, 7).flat(8).hills(2, 20, 3).flat(10);
      b.kicker(12, 4).coinArc(7, 24, 4.5).flat(28).sign('Meta').finishLine().flat(30);
    },
  },
  {
    id: 'constanza',
    n: 5,
    name: 'Montañas de Constanza',
    place: 'La Vega',
    blurb: 'El techo del Caribe: subidas empinadas entre sembradíos y neblina fría.',
    theme: 'constanza',
    grip: 1.05,
    unlock: 8,
    stars: [51, 41],
    build: (b) => {
      b.flat(16).sign('Constanza').slope(24, 8).coinRow(5, 0, 4).flat(8).slope(20, -6).flat(6);
      b.slope(28, 12).flat(6).kicker(7, 1.5).slope(26, -10).coinRow(6, 0, 4).flat(10);
      b.hills(3, 14, 2.5).slope(22, 9).bumps(12, 0.3).flat(8).slope(30, -12).flat(10);
      b.kicker(9, 2.2).coinArc(5, 14, 2.4).flat(12).slope(26, 11).coinRow(5, 0, 5).flat(6);
      b.ramp(2.5, 1.2).flat(4).ramp(2.5, 1.2).flat(4).slope(30, -14).flat(12).hills(2, 16, 2.4).flat(8);
      b.slope(30, 10).flat(10).sign('Meta').finishLine().flat(30);
    },
  },
  {
    id: 'santiago',
    n: 6,
    name: 'Calles de Santiago',
    place: 'Santiago de los Caballeros',
    blurb: 'Contenes, escalones, badenes y rampas de tablones camino al Monumento.',
    theme: 'santiago',
    grip: 1.1,
    unlock: 11,
    stars: [44, 35],
    build: (b) => {
      b.flat(16).sign('Santiago').step(0.35).flat(10).step(-0.35).flat(8).bumps(10, 0.4, 2).coinRow(5, 0, 2.5).flat(10);
      b.step(0.3).flat(5).step(0.3).flat(5).step(0.3).flat(10).step(-0.9).flat(12).kicker(6, 1.5).coinArc(4, 10, 1.6).flat(14);
      b.dips(3, 8, 0.8).flat(8).tabletop(2.5, 7, 8, 7).flat(10).step(0.4).flat(6).step(-0.4).coinRow(6, 0, 2.5).flat(10);
      b.kicker(7, 2.2).coinArc(5, 13, 2.2).flat(14).step(0.6).flat(4).step(0.6).flat(4).step(0.6).flat(4).step(-1.8).flat(12);
      b.bumps(14, 0.45, 2).flat(6).kicker(9, 2.8).coinArc(6, 16, 3).flat(20).slope(14, 3).flat(10);
      b.sign('Monumento').flat(8).sign('Meta').finishLine().flat(30);
    },
  },
  {
    id: 'barahona',
    n: 7,
    name: 'Costa de Barahona',
    place: 'Barahona',
    blurb: 'Acantilados sobre el mar más azul: saltos largos y caídas que quitan el aliento.',
    theme: 'barahona',
    grip: 1,
    unlock: 14,
    stars: [53, 43],
    build: (b) => {
      b.flat(16).sign('Barahona').slope(20, 6).flat(8).kicker(8, 2, 8).coinArc(6, 16, 2.5).flat(16);
      b.hills(2, 16, 2.4).slope(22, 8).flat(6).kicker(8, 2.2, 9).coinArc(6, 18, 3).flat(14).coinRow(5, 0, 3);
      b.dips(2, 18, 3).flat(8).slope(26, 10).flat(6).kicker(9, 2.6, 12).coinArc(7, 22, 3.5).flat(18);
      b.hills(3, 14, 2).flat(8).tabletop(3, 12, 12, 14).flat(10).slope(20, 6).kicker(8, 2, 8).flat(18);
      b.bumps(16, 0.4).flat(8).sign('Meta').finishLine().flat(30);
    },
  },
  {
    id: 'pico',
    n: 8,
    name: 'Subida al Pico Duarte',
    place: 'Cordillera Central',
    blurb: 'El reto final: la montaña más alta del Caribe. Rocas, pendientes brutales y viento.',
    theme: 'pico',
    grip: 1.05,
    unlock: 17,
    stars: [84, 68],
    build: (b) => {
      b.flat(16).sign('Pico Duarte').slope(26, 9).bumps(10, 0.4).slope(24, 9).coinRow(5, 0, 4).flat(6);
      b.ramp(2, 1).flat(3).ramp(2, 1).flat(3).ramp(2, 1).flat(6).slope(30, 12).flat(5).kicker(7, 1.6, 4).flat(8);
      b.slope(28, -8).hills(2, 14, 2.4).slope(32, 14).coinRow(6, 0, 5).flat(6).bumps(12, 0.45, 1.6);
      b.slope(30, 13).flat(4).ramp(2.5, 1.2).flat(4).ramp(2.5, 1.2).flat(8).slope(26, -10).flat(6);
      b.kicker(8, 2.2).coinArc(5, 14, 2.6).flat(10).slope(34, 16).coinRow(6, 0, 5).flat(8).bumps(10, 0.4);
      b.slope(30, 14).flat(12).sign('3,098 m').flat(4).sign('Meta').finishLine().flat(30);
    },
  },
];

export const LEVEL_IDS = LEVELS.map((l) => l.id);
export const levelById = (id: string) => LEVELS.find((l) => l.id === id);

const cache = new Map<string, Terrain>();
/** The terrain of a level (built once and cached). */
export function levelTerrain(id: string): Terrain {
  let t = cache.get(id);
  if (!t) {
    const def = levelById(id);
    if (!def) throw new Error(`unknown level ${id}`);
    const b = new TerrainBuilder();
    def.build(b);
    t = b.build();
    cache.set(id, t);
  }
  return t;
}

/** Stars for a finished run time (seconds). */
export function starsFor(def: LevelDef, seconds: number): number {
  if (seconds <= def.stars[1]) return 3;
  if (seconds <= def.stars[0]) return 2;
  return 1;
}
