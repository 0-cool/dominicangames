import type { FastifyInstance } from 'fastify';
import { eq, sql } from 'drizzle-orm';
import { MOTO_GAME_ID, type Leaderboard } from '@sd/shared';
import { LEVELS } from '@sd/moto/sim';
import type { Ctx } from '../../app.ts';
import type { DB } from '../../db/index.ts';
import { motoGarages } from '../../db/schema.ts';
import type { AchievementDef, GameModule, GameProgress } from '../../platform/modules.ts';
import { garageOf, levelBests, registerMotoApi } from './api.ts';

const GAME = MOTO_GAME_ID;
const def = (id: string, title: string, description: string, icon: string, points: number): AchievementDef => ({ id, gameId: GAME, title, description, icon, points });

/** Single-run achievements (verified runs only). */
const RUN_RULES: { def: AchievementDef; sql: ReturnType<typeof sql> }[] = [
  { def: def('moto_primera_ruta', 'Primera ruta', 'Llega a la meta de cualquier ruta.', 'flag', 10), sql: sql`(stats->>'finished')::int = 1` },
  { def: def('moto_tres_estrellas', 'Tres estrellas', 'Consigue 3 estrellas en una ruta.', 'star', 20), sql: sql`(stats->>'stars')::int >= 3` },
  { def: def('moto_mortal', 'Mortal', 'Aterriza tu primer mortal.', 'moto', 15), sql: sql`(stats->>'flips')::int >= 1` },
  { def: def('moto_doble_mortal', 'Doble mortal', 'Dos vueltas completas en un mismo salto.', 'crown', 30), sql: sql`(stats->>'bestJumpFlips')::int >= 2` },
  { def: def('moto_caballito', 'Caballito largo', 'Mantén un caballito durante 5 segundos.', 'speed', 20), sql: sql`(stats->>'longestWheelieMs')::int >= 5000` },
  { def: def('moto_vuelo', 'Piloto de avión', 'Vuela 3 segundos en un solo salto.', 'timer', 20), sql: sql`(stats->>'longestAirMs')::int >= 3000` },
];
const STARS_COLLECTOR = def('moto_coleccionista', 'Coleccionista de estrellas', 'Reúne 12 estrellas entre todas las rutas.', 'trophy', 30);
const ALL_ROUTES = def('moto_todas_las_rutas', 'De punta a punta', 'Termina las ocho rutas del país.', 'landmark', 50);
const MECHANIC = def('moto_mecanico', 'Mecánico', 'Compra tu primera mejora en el taller.', 'shield', 10);
const MAXED = def('moto_a_todo_motor', 'A todo motor', 'Lleva una pieza de tu motor al nivel máximo.', 'crown', 40);

export const MOTO_ACHIEVEMENTS: AchievementDef[] = [...RUN_RULES.map((r) => r.def), STARS_COLLECTOR, ALL_ROUTES, MECHANIC, MAXED];

const fmt = (ms: number) => {
  const s = ms / 1000;
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(2).padStart(5, '0')}`;
};

class MotoRd implements GameModule {
  readonly id = GAME;
  readonly achievements = MOTO_ACHIEVEMENTS;

  registerRoutes(app: FastifyInstance, ctx: Ctx) {
    registerMotoApi(app, ctx, { achievements: this.achievements });
  }

  async evaluateAchievements(db: DB, userId: string) {
    const runs = sql`select finished_at, stats, state from arcade_runs where game_id = ${GAME} and user_id = ${userId} and status = 'verified'`;
    const cols = sql.join(
      RUN_RULES.map((r, i) => sql`min(finished_at) filter (where ${r.sql}) as ${sql.raw(`a${i}`)}`),
      sql`, `,
    );
    const [a] = (await db.execute<Record<string, Date | string | null>>(sql`select ${cols} from (${runs}) r`)).rows;
    const out: { id: string; at: Date | null }[] = [];
    RUN_RULES.forEach((r, i) => a?.[`a${i}`] && out.push({ id: r.def.id, at: new Date(a[`a${i}`] as string) }));
    // stars and routes: the time the total crossed the mark (best stars per level, in order of runs)
    const rows = (await db.execute<{ finished_at: Date | string; level: string; stars: number; finished: number }>(sql`
      select finished_at, state->>'levelId' as level, (stats->>'stars')::int as stars, (stats->>'finished')::int as finished
      from (${runs}) r order by finished_at`)).rows;
    const best = new Map<string, number>();
    const done = new Set<string>();
    let starsAt: Date | null = null;
    let routesAt: Date | null = null;
    for (const r of rows) {
      if (Number(r.stars) > (best.get(r.level) ?? 0)) best.set(r.level, Number(r.stars));
      if (Number(r.finished)) done.add(r.level);
      const total = [...best.values()].reduce((s, v) => s + v, 0);
      if (!starsAt && total >= 12) starsAt = new Date(r.finished_at);
      if (!routesAt && LEVELS.every((l) => done.has(l.id))) routesAt = new Date(r.finished_at);
    }
    if (starsAt) out.push({ id: STARS_COLLECTOR.id, at: starsAt });
    if (routesAt) out.push({ id: ALL_ROUTES.id, at: routesAt });
    const [g] = await db.select({ first: motoGarages.firstUpgradeAt, maxed: motoGarages.maxedAt }).from(motoGarages).where(eq(motoGarages.userId, userId));
    if (g?.first) out.push({ id: MECHANIC.id, at: g.first });
    if (g?.maxed) out.push({ id: MAXED.id, at: g.maxed });
    return out;
  }

  async progress(db: DB, userId: string): Promise<GameProgress | null> {
    const [levels, agg] = await Promise.all([
      levelBests(db, userId),
      db.execute<{ runs: number; last: Date | string | null }>(sql`select count(*)::int as runs, max(finished_at) as last from arcade_runs where game_id = ${GAME} and user_id = ${userId} and status = 'verified'`),
    ]);
    const runs = Number(agg.rows[0]?.runs ?? 0);
    if (!runs) return null;
    const garage = await garageOf(db, userId);
    const stars = Object.values(levels).reduce((s, l) => s + l.stars, 0);
    const finished = LEVELS.filter((l) => levels[l.id]?.bestMs != null).length;
    return {
      gameId: GAME,
      summary: `${stars} / ${LEVELS.length * 3} estrellas · ${finished} de ${LEVELS.length} rutas · ${garage.coins.toLocaleString('es-DO')} monedas`,
      completion: stars / (LEVELS.length * 3),
      updatedAt: agg.rows[0]?.last ? new Date(agg.rows[0].last).toISOString() : null,
      milestones: LEVELS.map((l) => {
        const b = levels[l.id];
        return { id: l.id, title: `${l.n}. ${l.name}`, status: (b?.bestMs != null ? 'completed' : b ? 'started' : 'pending') as GameProgress['milestones'][number]['status'], detail: b?.bestMs != null ? `${'★'.repeat(b.stars)}${'☆'.repeat(3 - b.stars)} · ${fmt(b.bestMs)}` : undefined };
      }),
      stats: [
        { label: 'Estrellas', value: `${stars} / ${LEVELS.length * 3}` },
        { label: 'Rutas terminadas', value: `${finished} / ${LEVELS.length}` },
        { label: 'Monedas', value: garage.coins.toLocaleString('es-DO') },
        { label: 'Partidas', value: String(runs) },
      ],
    };
  }

  /** Community page: total stars per player (accounts that show in rankings). */
  async leaderboards(db: DB, limit: number): Promise<Leaderboard[]> {
    const r = await db.execute<{ username: string; avatar: string | null; stars: number }>(sql`
      select u.username, u.avatar, sum(b.stars)::int as stars from (
        select r.user_id, r.state->>'levelId' as level, max((r.stats->>'stars')::int) as stars
        from arcade_runs r where r.game_id = ${GAME} and r.status = 'verified' and not r.hidden and r.user_id is not null
        group by 1, 2
      ) b join users u on u.id = b.user_id
      where u.show_in_rankings and u.status = 'active'
      group by u.id, u.username, u.avatar having sum(b.stars) > 0
      order by stars desc, u.username asc limit ${limit}`);
    return [
      {
        id: 'moto_estrellas',
        gameId: GAME,
        title: 'Moto RD — Estrellas',
        description: 'Estrellas reunidas entre las ocho rutas (la mejor de cada ruta).',
        unit: 'estrellas',
        entries: r.rows.map((row, i) => ({ rank: i + 1, username: row.username, avatar: row.avatar, value: Number(row.stars), display: `${row.stars} ★` })),
      },
    ];
  }
}

export const motoRd = new MotoRd();
