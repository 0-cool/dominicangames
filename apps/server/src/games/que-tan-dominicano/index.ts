import type { FastifyInstance } from 'fastify';
import { and, eq, sql } from 'drizzle-orm';
import { TRIVIA_CATEGORIES, TRIVIA_CLASSIFICATIONS, TRIVIA_GAME_ID, triviaClassification, type Leaderboard } from '@sd/shared';
import type { Ctx } from '../../app.ts';
import type { DB } from '../../db/index.ts';
import { arcadeRuns } from '../../db/schema.ts';
import type { AchievementDef, GameModule, GameProgress } from '../../platform/modules.ts';
import { registerTriviaApi, triviaTable } from './api.ts';

const GAME = TRIVIA_GAME_ID;

const def = (id: string, title: string, description: string, icon: string, points: number): AchievementDef => ({ id, gameId: GAME, title, description, icon, points });

/**
 * Achievements. Single-run ones look at one finished run; cumulative ones add up correct answers over every finished
 * run (they unlock at the run that crossed the mark). All runs are scored by the server, so all of them count.
 */
const RUN_RULES: { def: AchievementDef; sql: ReturnType<typeof sql> }[] = [
  { def: def('qtd_primer_intento', 'Primer intento', 'Termina tu primera partida respondiendo al menos una pregunta.', 'star', 10), sql: sql`coalesce((stats->>'asked')::int, 0) >= 1` },
  { def: def('qtd_calentando_motores', 'Calentando motores', 'Responde 5 preguntas seguidas correctamente.', 'speed', 15), sql: sql`coalesce((stats->>'bestStreak')::int, 0) >= 5` },
  { def: def('qtd_buen_dominicano', 'Buen dominicano', 'Responde 10 preguntas seguidas correctamente.', 'flag', 25), sql: sql`coalesce((stats->>'bestStreak')::int, 0) >= 10` },
  { def: def('qtd_de_pura_cepa', 'De pura cepa', 'Responde 20 preguntas seguidas correctamente.', 'shield', 40), sql: sql`coalesce((stats->>'bestStreak')::int, 0) >= 20` },
  { def: def('qtd_cerebro_dominicano', 'Cerebro dominicano', 'Responde 30 preguntas seguidas correctamente.', 'crown', 60), sql: sql`coalesce((stats->>'bestStreak')::int, 0) >= 30` },
];
const TOTAL_RULES: { def: AchievementDef; key: string; need: number }[] = [
  { def: def('qtd_experto_cultura', 'Experto en cultura', 'Acierta 10 preguntas de nivel Experto (en total).', 'trophy', 30), key: 'expertCorrect', need: 10 },
  { def: def('qtd_sazon_dominicano', 'Sazón dominicano', 'Acierta 20 preguntas de Gastronomía (en total).', 'trophy', 25), key: 'cat_gastronomia', need: 20 },
  { def: def('qtd_historia_viva', 'Historia viva', 'Acierta 20 preguntas de Historia (en total).', 'landmark', 25), key: 'cat_historia', need: 20 },
  { def: def('qtd_farandulero', 'Farandulero', 'Acierta 20 preguntas de Farándula (en total).', 'star', 25), key: 'cat_farandula', need: 20 },
  { def: def('qtd_melomano', 'Melómano', 'Acierta 20 preguntas de Música (en total).', 'star', 25), key: 'cat_musica', need: 20 },
];
const RECORD = def('qtd_el_que_mas_sabe', 'El que más sabe', 'Supera tu propio récord de puntos.', 'crown', 20);

export const TRIVIA_ACHIEVEMENTS: AchievementDef[] = [...RUN_RULES.map((r) => r.def), ...TOTAL_RULES.map((r) => r.def), RECORD];

const fmtPts = (n: number) => `${Math.round(n).toLocaleString('es-DO')} pts`;

/** ¿Qué tan dominicano eres? as a DominicanGames game module (guest play, server-scored runs, rankings). */
class QueTanDominicano implements GameModule {
  readonly id = GAME;
  readonly achievements = TRIVIA_ACHIEVEMENTS;

  registerRoutes(app: FastifyInstance, ctx: Ctx) {
    registerTriviaApi(app, ctx, { achievements: this.achievements });
  }

  async evaluateAchievements(db: DB, userId: string) {
    const runs = sql`select finished_at, score, stats from arcade_runs where game_id = ${GAME} and user_id = ${userId} and status = 'verified'`;
    const singles = sql.join(
      RUN_RULES.map((r, i) => sql`min(finished_at) filter (where ${r.sql}) as ${sql.raw(`a${i}`)}`),
      sql`, `,
    );
    const totals = sql.join(
      TOTAL_RULES.map((r, i) => sql`min(finished_at) filter (where ${sql.raw(`c${i}`)} >= ${r.need}) as ${sql.raw(`t${i}`)}`),
      sql`, `,
    );
    const running = sql.join(
      TOTAL_RULES.map((r, i) => sql`sum(coalesce((stats->>${r.key})::int, 0)) over (order by finished_at) as ${sql.raw(`c${i}`)}`),
      sql`, `,
    );
    const [a] = (await db.execute<Record<string, Date | string | null>>(sql`select ${singles} from (${runs}) r`)).rows;
    const [t] = (await db.execute<Record<string, Date | string | null>>(sql`select ${totals} from (select finished_at, ${running} from (${runs}) r) x`)).rows;
    // a run that beat every earlier run of the player
    const [rec] = (
      await db.execute<{ at: Date | string | null }>(sql`
        select min(finished_at) as at from (
          select finished_at, score, max(score) over (order by finished_at rows between unbounded preceding and 1 preceding) as prev from (${runs}) r
        ) x where prev is not null and score > prev`)
    ).rows;
    const out: { id: string; at: Date | null }[] = [];
    RUN_RULES.forEach((r, i) => a?.[`a${i}`] && out.push({ id: r.def.id, at: new Date(a[`a${i}`] as string) }));
    TOTAL_RULES.forEach((r, i) => t?.[`t${i}`] && out.push({ id: r.def.id, at: new Date(t[`t${i}`] as string) }));
    if (rec?.at) out.push({ id: RECORD.id, at: new Date(rec.at) });
    return out;
  }

  async progress(db: DB, userId: string): Promise<GameProgress | null> {
    const [agg] = await db
      .select({
        runs: sql<number>`count(*)::int`,
        best: sql<number | null>`max(${arcadeRuns.score})`,
        bestCorrect: sql<number>`coalesce(max((${arcadeRuns.stats}->>'correct')::int), 0)::int`,
        totalCorrect: sql<number>`coalesce(sum((${arcadeRuns.stats}->>'correct')::int), 0)::int`,
        bestStreak: sql<number>`coalesce(max((${arcadeRuns.stats}->>'bestStreak')::int), 0)::int`,
        last: sql<Date | null>`max(${arcadeRuns.finishedAt})`,
      })
      .from(arcadeRuns)
      .where(and(eq(arcadeRuns.gameId, GAME), eq(arcadeRuns.userId, userId), eq(arcadeRuns.status, 'verified')));
    if (!agg || !agg.runs) return null;
    const bestCorrect = Number(agg.bestCorrect);
    const best = agg.best === null ? 0 : Number(agg.best);
    const top = TRIVIA_CLASSIFICATIONS[TRIVIA_CLASSIFICATIONS.length - 1].min;
    return {
      gameId: GAME,
      summary: `${triviaClassification(bestCorrect)} · Récord ${fmtPts(best)} · ${agg.runs} ${agg.runs === 1 ? 'partida' : 'partidas'}`,
      completion: Math.min(1, bestCorrect / top),
      updatedAt: agg.last ? new Date(agg.last).toISOString() : null,
      milestones: TRIVIA_CLASSIFICATIONS.map((c) => ({
        id: `nivel_${c.min}`,
        title: c.title,
        status: (bestCorrect >= c.min ? 'completed' : 'pending') as GameProgress['milestones'][number]['status'],
        detail: c.min === 0 ? undefined : `${c.min}+ aciertos en una partida`,
      })),
      stats: [
        { label: 'Récord', value: fmtPts(best) },
        { label: 'Mejor partida', value: `${bestCorrect} ${bestCorrect === 1 ? 'acierto' : 'aciertos'}` },
        { label: 'Mejor racha', value: String(agg.bestStreak) },
        { label: 'Partidas', value: String(agg.runs) },
        { label: 'Aciertos en total', value: String(agg.totalCorrect) },
        { label: 'Categorías', value: String(TRIVIA_CATEGORIES.length) },
      ],
    };
  }

  async leaderboards(db: DB, limit: number): Promise<Leaderboard[]> {
    const rows = await triviaTable(db, 'all', limit);
    return [
      {
        id: 'qtd_records',
        gameId: GAME,
        title: '¿Qué tan dominicano eres? — Récords',
        description: 'Mejores puntuaciones. Empates: más aciertos, mejor racha y luego quien llegó primero.',
        unit: 'puntos',
        entries: rows.map((r) => ({ rank: r.rank, username: r.name, avatar: r.avatar, value: r.score, display: `${fmtPts(r.score)} · ${r.correct} aciertos`, guest: r.guest })),
      },
    ];
  }
}

export const queTanDominicano = new QueTanDominicano();
