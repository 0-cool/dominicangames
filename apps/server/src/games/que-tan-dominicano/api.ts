import { randomInt } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, desc, eq, gt, inArray, isNull, ne, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import {
  TRIVIA_CATEGORIES,
  TRIVIA_CONFIG,
  TRIVIA_DIFFICULTIES,
  TRIVIA_GAME_ID,
  guestNameSchema,
  triviaAnswerPoints,
  triviaAnswerSchema,
  triviaClassification,
  triviaQuestionInputSchema,
  triviaSecretSchema,
  triviaSelectQuestion,
  triviaShuffle,
  type TriviaAnswerResponse,
  type TriviaCategory,
  type TriviaCategoryResult,
  type TriviaDifficulty,
  type TriviaEndReason,
  type TriviaLeaderboard,
  type TriviaLeaderboardEntry,
  type TriviaMe,
  type TriviaPeriod,
  type TriviaQuestionAdmin,
  type TriviaQuestionView,
  type TriviaResult,
  type TriviaResumeResponse,
  type TriviaRunState,
  type TriviaStartResponse,
} from '@sd/shared';
import type { Ctx } from '../../app.ts';
import type { DB } from '../../db/index.ts';
import { arcadeRuns, triviaQuestions, userAchievements, users } from '../../db/schema.ts';
import { HttpError, badRequest, conflict, forbidden, notFound, unauthorized } from '../../lib/errors.ts';
import { hmacSha256, randomToken, safeEqual, sha256 } from '../../lib/crypto.ts';
import { limit } from '../../lib/limits.ts';
import { requireAdmin, type AuthUser } from '../../plugins/security.ts';
import { isPlayable, type GameRow } from '../../platform/catalog.ts';
import { syncAchievements } from '../../platform/achievements.ts';
import { audit } from '../../services/audit.ts';
import { nickProblem } from '../el-tapon/names.ts';
import seedBank from './questions.json' with { type: 'json' };

const GAME = TRIVIA_GAME_ID;
const uuid = z.uuid();
/** Version of the run state stored in arcade_runs.state (and in sim_version). */
const STATE_VERSION = 1;
/** Questions a run can hold (a hard cap far above the bank size, so a run can never grow without bound). */
const MAX_QUESTIONS = 1000;
const TABLE_LIMIT = 100;

/** One asked question: id, difficulty, category, shuffle (`o[i]` = canonical option shown at i), and the outcome. */
interface Asked {
  q: string;
  d: TriviaDifficulty;
  c: TriviaCategory;
  o: number[];
  /** Displayed index the player chose (set once answered). */
  choice?: number;
  ok?: boolean;
  pts?: number;
  bonus?: number;
}

interface RunState {
  v: number;
  asked: Asked[];
  score: number;
  correct: number;
  streak: number;
  bestStreak: number;
  lastPoints: number;
  /** Ids of questions played in the owner's recent runs: only reused when nothing else is left. */
  recent: string[];
  ended: TriviaEndReason | null;
  /** Best score of the owner before this run (set when the run ends). */
  previousBest: number | null;
}

interface PoolQuestion {
  id: string;
  category: TriviaCategory;
  difficulty: TriviaDifficulty;
  question: string;
  options: string[];
  answerIndex: number;
  explanation: string;
  sourceUrl: string;
  sourceTitle: string;
}

const rand = () => randomInt(0, 2 ** 32) / 2 ** 32;

/** Who may play: guests when the catalog entry allows guest play, accounts when the game is playable for them. */
async function access(req: FastifyRequest, ctx: Ctx): Promise<{ user: AuthUser | null; game: GameRow }> {
  const user = req.user;
  if (user?.status === 'suspended') throw forbidden('suspended', 'Tu cuenta está suspendida. Contacta a soporte.');
  const game = await ctx.catalog.get(GAME);
  if (game && (user ? isPlayable(game, user) : game.guestPlay && isPlayable(game, null))) return { user, game };
  if (game && !user && game.status === 'published' && game.launchPath) throw unauthorized('Inicia sesión para jugar.');
  throw forbidden('game_unavailable', 'Este juego todavía no está disponible.');
}

function publicState(s: RunState): TriviaRunState {
  return { score: s.score, correct: s.correct, streak: s.streak, bestStreak: s.bestStreak, lastPoints: s.lastPoints };
}

function view(a: Asked, seq: number, q: PoolQuestion): TriviaQuestionView {
  return { seq, id: q.id, category: q.category, difficulty: q.difficulty, question: q.question, options: a.o.map((i) => q.options[i]) };
}

function runStats(s: RunState): Record<string, number> {
  const answered = s.asked.filter((a) => a.ok !== undefined);
  const maxDifficulty = answered.reduce((m, a) => (a.ok ? Math.max(m, TRIVIA_DIFFICULTIES.indexOf(a.d)) : m), -1);
  const stats: Record<string, number> = {
    correct: s.correct,
    bestStreak: s.bestStreak,
    asked: answered.length,
    maxDifficulty,
    expertCorrect: answered.filter((a) => a.ok && a.d === 'experto').length,
  };
  for (const c of TRIVIA_CATEGORIES) stats[`cat_${c}`] = answered.filter((a) => a.ok && a.c === c).length;
  return stats;
}

function categoryResults(s: RunState): TriviaCategoryResult[] {
  return TRIVIA_CATEGORIES.map((category) => {
    const list = s.asked.filter((a) => a.c === category && a.ok !== undefined);
    return { category, asked: list.length, correct: list.filter((a) => a.ok).length };
  }).filter((c) => c.asked > 0);
}

// ───────────── Rankings: best run per player, ordered by score, correct answers, best streak, earliest ─────────────

function periodFilter(period: TriviaPeriod): SQL {
  if (period === 'week') return sql`and r.finished_at > now() - interval '7 days'`;
  if (period === 'day') return sql`and (r.finished_at at time zone 'America/Santo_Domingo')::date = (now() at time zone 'America/Santo_Domingo')::date`;
  return sql``;
}

function bestsSql(period: TriviaPeriod): SQL {
  return sql`
    select distinct on (x.pk) x.pk, x.user_id, x.guest_name, x.score, x.correct, x.best_streak, x.finished_at
    from (
      select coalesce(r.user_id::text, 'g:' || lower(r.guest_name)) as pk, r.user_id, r.guest_name, r.score,
        coalesce((r.stats->>'correct')::int, 0) as correct, coalesce((r.stats->>'bestStreak')::int, 0) as best_streak, r.finished_at
      from arcade_runs r
      left join users u on u.id = r.user_id
      where r.game_id = ${GAME} and r.status = 'verified' and not r.hidden
        and (r.user_id is null or (u.show_in_rankings and u.status = 'active'))
        and (r.user_id is not null or r.guest_name is not null)
        and r.score > 0
        ${periodFilter(period)}
    ) x
    order by x.pk, x.score desc, x.correct desc, x.best_streak desc, x.finished_at asc`;
}

interface BestRow extends Record<string, unknown> {
  user_id: string | null;
  guest_name: string | null;
  score: number;
  correct: number;
  best_streak: number;
  finished_at: Date | string;
  username: string | null;
  avatar: string | null;
}

export async function triviaTable(db: DB, period: TriviaPeriod, n: number): Promise<TriviaLeaderboardEntry[]> {
  const r = await db.execute<BestRow>(
    sql`select b.*, u.username, u.avatar from (${bestsSql(period)}) b left join users u on u.id = b.user_id
        order by b.score desc, b.correct desc, b.best_streak desc, b.finished_at asc limit ${n}`,
  );
  return r.rows.map((row, i) => ({
    rank: i + 1,
    name: row.user_id ? (row.username ?? '—') : (row.guest_name ?? '—'),
    avatar: row.user_id ? row.avatar : null,
    guest: !row.user_id,
    score: Number(row.score),
    correct: Number(row.correct),
    bestStreak: Number(row.best_streak),
    at: new Date(row.finished_at).toISOString(),
  }));
}

/** The best entry of a player in a period (account or guest nickname) — the row the tables would show. */
async function bestEntry(db: DB, who: { userId: string | null; guestName: string | null }, period: TriviaPeriod) {
  const r = await db.execute<BestRow>(sql`
    select r.score, coalesce((r.stats->>'correct')::int, 0) as correct, coalesce((r.stats->>'bestStreak')::int, 0) as best_streak, r.finished_at
    from arcade_runs r
    where r.game_id = ${GAME} and r.status = 'verified' and not r.hidden
      and ${who.userId ? sql`r.user_id = ${who.userId}` : sql`r.user_id is null and lower(r.guest_name) = lower(${who.guestName ?? ''})`}
      ${periodFilter(period)}
    order by r.score desc, correct desc, best_streak desc, r.finished_at asc limit 1`);
  const row = r.rows[0];
  return row ? { score: Number(row.score), correct: Number(row.correct), bestStreak: Number(row.best_streak), at: new Date(row.finished_at) } : null;
}

/** Position an entry has in a table (1 + entries strictly ahead of it). */
async function rankOf(db: DB, period: TriviaPeriod, e: { score: number; correct: number; bestStreak: number; at: Date }): Promise<number> {
  const r = await db.execute<{ n: number }>(sql`
    select count(*)::int as n from (${bestsSql(period)}) b
    where b.score > ${e.score}
      or (b.score = ${e.score} and b.correct > ${e.correct})
      or (b.score = ${e.score} and b.correct = ${e.correct} and b.best_streak > ${e.bestStreak})
      or (b.score = ${e.score} and b.correct = ${e.correct} and b.best_streak = ${e.bestStreak} and b.finished_at < ${e.at.toISOString()}::timestamptz)`);
  return Number(r.rows[0]?.n ?? 0) + 1;
}

/** Best verified score of a player before a given run. */
async function bestBefore(db: DB, who: { userId: string | null; guestName: string | null }, excludeRunId: string): Promise<number | null> {
  if (!who.userId && !who.guestName) return null;
  const owner = who.userId ? eq(arcadeRuns.userId, who.userId) : and(isNull(arcadeRuns.userId), sql`lower(${arcadeRuns.guestName}) = lower(${who.guestName})`);
  const [r] = await db
    .select({ best: sql<number | null>`max(${arcadeRuns.score})` })
    .from(arcadeRuns)
    .where(and(eq(arcadeRuns.gameId, GAME), eq(arcadeRuns.status, 'verified'), ne(arcadeRuns.id, excludeRunId), owner));
  return r?.best === null || r?.best === undefined ? null : Number(r.best);
}

export interface TriviaRules {
  readonly achievements: readonly { id: string; title: string; points: number }[];
}

/**
 * ¿Qué tan dominicano eres? — survival trivia API. The server owns the whole run: it picks every question, shuffles
 * the options, keeps the answer to itself until the player answers, scores and ends the run. A run is played with
 * its secret (guests and accounts alike); each answer must name the current question number, so replays and double
 * submissions are harmless.
 */
export function registerTriviaApi(app: FastifyInstance, ctx: Ctx, rules: TriviaRules) {
  const { db, cfg } = ctx;
  const ipHash = (req: FastifyRequest) => hmacSha256(cfg.CSRF_SECRET, `arcade-ip:${req.ip}`);
  const tableCache = new Map<string, { at: number; entries: TriviaLeaderboardEntry[] }>();

  // ── question bank: seeded from questions.json (new ids only), cached in memory, refreshed after admin edits ──
  let pool: { at: number; byId: Map<string, PoolQuestion>; items: PoolQuestion[] } | null = null;
  const invalidatePool = () => {
    pool = null;
  };
  async function loadPool() {
    if (pool && Date.now() - pool.at < 60_000) return pool;
    const rows = await db.select().from(triviaQuestions);
    const all = rows.map((r) => ({ ...r, category: r.category as TriviaCategory, difficulty: r.difficulty as TriviaDifficulty, active: r.active }));
    const byId = new Map<string, PoolQuestion>(all.map((q) => [q.id, q]));
    pool = { at: Date.now(), byId, items: all.filter((q) => q.active) };
    return pool;
  }

  app.addHook('onReady', async () => {
    const seed = (seedBank as unknown[]).map((raw) => {
      const q = raw as { id: string };
      const parsed = triviaQuestionInputSchema.safeParse(raw);
      if (!parsed.success) throw new Error(`que-tan-dominicano: invalid seed question ${q.id}: ${parsed.error.message}`);
      return { id: q.id, ...parsed.data };
    });
    for (let i = 0; i < seed.length; i += 100) await db.insert(triviaQuestions).values(seed.slice(i, i + 100)).onConflictDoNothing();
    invalidatePool();
  });

  /** Picks the next question for a run (or null when the bank is exhausted) and appends it to the state. */
  function nextQuestion(s: RunState, p: { items: PoolQuestion[] }): Asked | null {
    if (s.asked.length >= MAX_QUESTIONS) return null;
    const used = new Set(s.asked.map((a) => a.q));
    const last = s.asked.at(-1)?.c ?? null;
    const q = triviaSelectQuestion(p.items, used, new Set(s.recent), rand, last);
    if (!q) return null;
    const a: Asked = { q: q.id, d: q.difficulty, c: q.category, o: triviaShuffle(4, rand) };
    s.asked.push(a);
    return a;
  }

  async function loadRun(id: string, secret: string, req: FastifyRequest, exec: DB = db, lock = false) {
    if (!uuid.safeParse(id).success) throw notFound('Partida no encontrada.');
    const base = exec.select().from(arcadeRuns).where(and(eq(arcadeRuns.id, id), eq(arcadeRuns.gameId, GAME)));
    const [run] = lock ? await base.for('update') : await base;
    if (!run || !run.state || !safeEqual(sha256(secret), run.secretHash)) throw notFound('Partida no encontrada.');
    if (run.userId && req.user?.id !== run.userId) throw forbidden('not_your_run', 'Esta partida es de otra cuenta.');
    return { run, state: run.state as unknown as RunState };
  }

  /** Result screen data for a finished run (ranks are computed live: they move as others play). */
  async function buildResult(run: { id: string; userId: string | null; guestName: string | null }, s: RunState, unlocked: TriviaResult['unlocked'] = []): Promise<TriviaResult> {
    const who = { userId: run.userId, guestName: run.guestName };
    let rank: number | null = null;
    let weekRank: number | null = null;
    let dayRank: number | null = null;
    let visible = !!run.guestName;
    if (run.userId) {
      const [u] = await db.select({ show: users.showInRankings, status: users.status }).from(users).where(eq(users.id, run.userId));
      visible = !!u?.show && u.status === 'active';
    }
    if (visible) {
      const [all, week, day] = await Promise.all([bestEntry(db, who, 'all'), bestEntry(db, who, 'week'), bestEntry(db, who, 'day')]);
      [rank, weekRank, dayRank] = await Promise.all([all ? rankOf(db, 'all', all) : null, week ? rankOf(db, 'week', week) : null, day ? rankOf(db, 'day', day) : null]);
    }
    const stats = runStats(s);
    return {
      reason: s.ended ?? 'forfeit',
      score: s.score,
      correct: s.correct,
      bestStreak: s.bestStreak,
      highestDifficulty: stats.maxDifficulty >= 0 ? TRIVIA_DIFFICULTIES[stats.maxDifficulty] : null,
      categories: categoryResults(s),
      classification: triviaClassification(s.correct),
      previousBest: s.previousBest,
      newRecord: s.score > 0 && (s.previousBest === null ? !!(run.userId || run.guestName) : s.score > s.previousBest),
      rank,
      weekRank,
      dayRank,
      unlocked,
      needsName: !run.userId && !run.guestName && s.score > 0,
    };
  }

  /** After a run ends: achievements for accounts (best effort: the run itself is already saved). */
  async function afterEnd(req: FastifyRequest, userId: string | null): Promise<TriviaResult['unlocked']> {
    tableCache.clear();
    if (!userId) return [];
    try {
      const before = new Set((await db.select({ id: userAchievements.achievementId }).from(userAchievements).where(eq(userAchievements.userId, userId))).map((r) => r.id));
      await syncAchievements(db, ctx.modules, userId);
      const after = await db.select({ id: userAchievements.achievementId }).from(userAchievements).where(eq(userAchievements.userId, userId));
      const fresh = new Set(after.map((r) => r.id).filter((id) => !before.has(id)));
      return rules.achievements.filter((a) => fresh.has(a.id)).map((a) => ({ id: a.id, title: a.title, points: a.points }));
    } catch (err) {
      req.log.error({ err }, 'que-tan-dominicano: achievements sync failed');
      return [];
    }
  }

  app.post('/api/arcade/que-tan-dominicano/runs', { config: limit(cfg, 30, '1 minute') }, async (req, reply): Promise<TriviaStartResponse> => {
    const { user } = await access(req, ctx);
    const ip = ipHash(req);
    const [recentCount] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(arcadeRuns)
      .where(and(eq(arcadeRuns.ipHash, ip), eq(arcadeRuns.gameId, GAME), gt(arcadeRuns.startedAt, new Date(Date.now() - 3600_000))));
    if ((recentCount?.n ?? 0) >= Math.ceil(200 * cfg.RATE_LIMIT_SCALE)) throw new HttpError(429, 'rate_limited', 'Demasiadas partidas seguidas. Descansa un momento.');
    const p = await loadPool();
    if (!p.items.length) throw new HttpError(503, 'no_questions', 'No hay preguntas disponibles en este momento. Vuelve más tarde.');

    // questions of the owner's last finished runs are avoided while fresh ones remain
    const owner = user ? eq(arcadeRuns.userId, user.id) : and(isNull(arcadeRuns.userId), eq(arcadeRuns.ipHash, ip));
    const prev = await db
      .select({ state: arcadeRuns.state })
      .from(arcadeRuns)
      .where(and(eq(arcadeRuns.gameId, GAME), owner, eq(arcadeRuns.status, 'verified'), gt(arcadeRuns.finishedAt, new Date(Date.now() - 7 * 86400_000))))
      .orderBy(desc(arcadeRuns.finishedAt))
      .limit(TRIVIA_CONFIG.recentRuns);
    const recent = [...new Set(prev.flatMap((r) => ((r.state as unknown as RunState | null)?.asked ?? []).map((a) => a.q)))];

    const state: RunState = { v: STATE_VERSION, asked: [], score: 0, correct: 0, streak: 0, bestStreak: 0, lastPoints: 0, recent, ended: null, previousBest: null };
    const first = nextQuestion(state, p)!;
    const secret = randomToken(24);
    const [row] = await db
      .insert(arcadeRuns)
      .values({ gameId: GAME, userId: user?.id ?? null, seed: randomInt(1, 2 ** 31 - 1), simVersion: STATE_VERSION, secretHash: sha256(secret), ipHash: ip, state: state as unknown as Record<string, unknown> })
      .returning({ id: arcadeRuns.id });
    reply.code(201);
    return { runId: row.id, secret, state: publicState(state), question: view(first, 1, p.byId.get(first.q)!) };
  });

  app.post<{ Params: { id: string } }>('/api/arcade/que-tan-dominicano/runs/:id/answer', { config: limit(cfg, 120, '1 minute') }, async (req): Promise<TriviaAnswerResponse> => {
    const body = triviaAnswerSchema.parse(req.body);
    await access(req, ctx);
    const p = await loadPool();

    const out = await db.transaction(async (tx) => {
      const { run, state: s } = await loadRun(req.params.id, body.secret, req, tx as unknown as DB, true);
      const idx = body.seq - 1;
      const a = s.asked[idx];
      if (!a || a.q !== body.questionId) throw conflict('stale_question', 'Esa pregunta ya no está en juego. Recarga la partida.');
      const q = p.byId.get(a.q);
      if (!q) throw conflict('stale_question', 'Esa pregunta ya no está disponible. Recarga la partida.');
      if (a.ok !== undefined) {
        // the same answer sent twice (double click, retry after a network error): answer again, change nothing
        if (a.choice !== body.choice) throw conflict('already_answered', 'Ya respondiste esta pregunta.');
        return { run, s, a, q, fresh: false };
      }
      if (run.status !== 'started' || s.ended) throw conflict('run_over', 'Esta partida ya terminó.');
      if (idx !== s.asked.length - 1) throw conflict('stale_question', 'Esa pregunta ya no está en juego.');

      a.choice = body.choice;
      a.ok = a.o[body.choice] === q.answerIndex;
      if (a.ok) {
        s.streak += 1;
        s.correct += 1;
        s.bestStreak = Math.max(s.bestStreak, s.streak);
        const { base, bonus } = triviaAnswerPoints(a.d, s.streak);
        a.pts = base;
        a.bonus = bonus;
        s.score += base + bonus;
        s.lastPoints = base + bonus;
        if (!nextQuestion(s, p)) s.ended = 'exhausted';
      } else {
        a.pts = 0;
        a.bonus = 0;
        s.streak = 0;
        s.lastPoints = 0;
        s.ended = 'wrong';
      }
      if (s.ended) {
        s.previousBest = await bestBefore(tx as unknown as DB, { userId: run.userId, guestName: run.guestName }, run.id);
        const finishedAt = new Date();
        await tx
          .update(arcadeRuns)
          .set({ status: 'verified', score: s.score, durationMs: Math.min(2 ** 31 - 1, finishedAt.getTime() - run.startedAt.getTime()), stats: runStats(s), finishedAt, verifiedAt: finishedAt, state: s as unknown as Record<string, unknown> })
          .where(eq(arcadeRuns.id, run.id));
      } else {
        await tx.update(arcadeRuns).set({ state: s as unknown as Record<string, unknown> }).where(eq(arcadeRuns.id, run.id));
      }
      return { run, s, a, q, fresh: true };
    });

    const { run, s, a, q } = out;
    const correctIndex = a.o.indexOf(q.answerIndex);
    // the run ended on this question (wrong answer, bank exhausted, or a retry of the last answer of a left run)
    const isLast = body.seq === s.asked.length;
    const nextAsked = s.asked[body.seq];
    const nextQ = nextAsked ? p.byId.get(nextAsked.q) : undefined;
    const next = nextAsked && nextQ ? view(nextAsked, body.seq + 1, nextQ) : null;
    const result = s.ended && isLast ? await buildResult(run, s, out.fresh ? await afterEnd(req, run.userId) : []) : null;
    return { correct: !!a.ok, correctIndex, explanation: q.explanation, sourceUrl: q.sourceUrl, sourceTitle: q.sourceTitle, points: a.pts ?? 0, bonus: a.bonus ?? 0, state: publicState(s), next, result };
  });

  /** Back after a reload or a lost connection: the current question (same shuffle) or the final result. */
  app.post<{ Params: { id: string } }>('/api/arcade/que-tan-dominicano/runs/:id/resume', { config: limit(cfg, 60, '1 minute') }, async (req): Promise<TriviaResumeResponse> => {
    const { secret } = triviaSecretSchema.parse(req.body);
    const { run, state: s } = await loadRun(req.params.id, secret, req);
    const p = await loadPool();
    const cur = s.asked.at(-1);
    if (!s.ended && run.status === 'started' && cur && cur.ok === undefined) {
      const q = p.byId.get(cur.q);
      if (q) return { runId: run.id, state: publicState(s), question: view(cur, s.asked.length, q), result: null };
    }
    if (run.status !== 'verified') throw conflict('run_over', 'Esta partida ya no se puede continuar.');
    return { runId: run.id, state: publicState(s), question: null, result: await buildResult(run, s) };
  });

  /** The player leaves the run: it ends and counts with the points earned so far. */
  app.post<{ Params: { id: string } }>('/api/arcade/que-tan-dominicano/runs/:id/end', { config: limit(cfg, 30, '1 minute') }, async (req): Promise<TriviaResumeResponse> => {
    const { secret } = triviaSecretSchema.parse(req.body);
    await access(req, ctx);
    const { run, s, fresh } = await db.transaction(async (tx) => {
      const { run, state: s } = await loadRun(req.params.id, secret, req, tx as unknown as DB, true);
      if (s.ended || run.status !== 'started') return { run, s, fresh: false };
      // the question on screen is dropped (never answered)
      if (s.asked.at(-1)?.ok === undefined) s.asked.pop();
      s.ended = 'forfeit';
      s.previousBest = await bestBefore(tx as unknown as DB, { userId: run.userId, guestName: run.guestName }, run.id);
      const finishedAt = new Date();
      await tx
        .update(arcadeRuns)
        .set({ status: 'verified', score: s.score, durationMs: Math.min(2 ** 31 - 1, finishedAt.getTime() - run.startedAt.getTime()), stats: runStats(s), finishedAt, verifiedAt: finishedAt, state: s as unknown as Record<string, unknown> })
        .where(eq(arcadeRuns.id, run.id));
      return { run, s, fresh: true };
    });
    const unlocked = fresh ? await afterEnd(req, run.userId) : [];
    return { runId: run.id, state: publicState(s), question: null, result: await buildResult(run, s, unlocked) };
  });

  /** Guests: a nickname for the rankings, once the run is over. */
  app.post<{ Params: { id: string } }>('/api/arcade/que-tan-dominicano/runs/:id/name', { config: limit(cfg, 20, '1 minute') }, async (req): Promise<TriviaResumeResponse> => {
    const body = triviaSecretSchema.extend({ guestName: guestNameSchema }).parse(req.body);
    const { run, state: s } = await loadRun(req.params.id, body.secret, req);
    if (run.userId) throw conflict('account_run', 'Las partidas con cuenta aparecen con tu nombre de usuario.');
    if (run.status !== 'verified') throw conflict('run_not_over', 'Termina la partida antes de elegir un apodo.');
    if (run.guestName) throw conflict('name_already_set', 'Esta partida ya tiene apodo.');
    if (!run.score) throw conflict('nothing_to_save', 'Las partidas sin puntos no entran en el ranking.');
    const name = body.guestName;
    const problem = nickProblem(name);
    if (problem) throw badRequest('guest_name_invalid', problem === 'reserved' ? 'Ese apodo está reservado. Elige otro.' : 'Ese apodo no está permitido. Elige otro.');
    const [taken] = await db.select({ id: users.id }).from(users).where(sql`lower(${users.username}) = lower(${name})`);
    if (taken) throw conflict('guest_name_taken', 'Ese apodo es el nombre de una cuenta registrada. Elige otro o entra con tu cuenta.');
    s.previousBest = await bestBefore(db, { userId: null, guestName: name }, run.id);
    const [updated] = await db
      .update(arcadeRuns)
      .set({ guestName: name, state: s as unknown as Record<string, unknown> })
      .where(and(eq(arcadeRuns.id, run.id), isNull(arcadeRuns.guestName)))
      .returning({ id: arcadeRuns.id });
    if (!updated) throw conflict('name_already_set', 'Esta partida ya tiene apodo.');
    tableCache.clear();
    return { runId: run.id, state: publicState(s), question: null, result: await buildResult({ ...run, guestName: name }, s) };
  });

  app.get<{ Querystring: { period?: string; limit?: string } }>('/api/arcade/que-tan-dominicano/leaderboard', { config: limit(cfg, 120, '1 minute') }, async (req): Promise<TriviaLeaderboard> => {
    const period: TriviaPeriod = req.query.period === 'week' ? 'week' : req.query.period === 'day' ? 'day' : 'all';
    const n = Math.min(TABLE_LIMIT, Math.max(1, Number.parseInt(req.query.limit ?? '10', 10) || 10));
    const key = `${period}:${n}`;
    let hit = tableCache.get(key);
    if (!hit || Date.now() - hit.at > 5000) {
      hit = { at: Date.now(), entries: await triviaTable(db, period, n) };
      tableCache.set(key, hit);
    }
    let me: TriviaLeaderboard['me'] = null;
    if (req.user) {
      const best = await bestEntry(db, { userId: req.user.id, guestName: null }, period);
      if (best) me = { best: best.score, correct: best.correct, rank: req.user.showInRankings ? await rankOf(db, period, best) : null };
    }
    return { period, entries: hit.entries, me };
  });

  app.get('/api/arcade/que-tan-dominicano/me', { config: limit(cfg, 60, '1 minute') }, async (req): Promise<TriviaMe> => {
    if (!req.user) throw unauthorized();
    const rows = await db
      .select({ score: arcadeRuns.score, stats: arcadeRuns.stats })
      .from(arcadeRuns)
      .where(and(eq(arcadeRuns.gameId, GAME), eq(arcadeRuns.userId, req.user.id), eq(arcadeRuns.status, 'verified')));
    const totals = new Map<TriviaCategory, number>();
    let bestCorrect = 0;
    let bestStreak = 0;
    let totalCorrect = 0;
    let best: number | null = null;
    for (const r of rows) {
      const st = r.stats ?? {};
      best = Math.max(best ?? 0, r.score ?? 0);
      bestCorrect = Math.max(bestCorrect, st.correct ?? 0);
      bestStreak = Math.max(bestStreak, st.bestStreak ?? 0);
      totalCorrect += st.correct ?? 0;
      for (const c of TRIVIA_CATEGORIES) totals.set(c, (totals.get(c) ?? 0) + (st[`cat_${c}`] ?? 0));
    }
    const entry = rows.length ? await bestEntry(db, { userId: req.user.id, guestName: null }, 'all') : null;
    return {
      runs: rows.length,
      bestScore: best,
      bestCorrect,
      bestStreak,
      totalCorrect,
      categories: TRIVIA_CATEGORIES.map((category) => ({ category, asked: 0, correct: totals.get(category) ?? 0 })),
      rank: entry && req.user.showInRankings ? await rankOf(db, 'all', entry) : null,
    };
  });

  // ───────────── Administration: question bank and moderation of the tables ─────────────
  const toAdmin = (r: typeof triviaQuestions.$inferSelect): TriviaQuestionAdmin => ({
    id: r.id,
    category: r.category as TriviaCategory,
    difficulty: r.difficulty as TriviaDifficulty,
    question: r.question,
    options: r.options,
    answerIndex: r.answerIndex,
    explanation: r.explanation,
    sourceUrl: r.sourceUrl,
    sourceTitle: r.sourceTitle,
    active: r.active,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  });

  app.get('/api/admin/trivia/questions', async (req) => {
    requireAdmin(req);
    const rows = await db.select().from(triviaQuestions).orderBy(triviaQuestions.category, triviaQuestions.id);
    return { questions: rows.map(toAdmin) };
  });

  app.post('/api/admin/trivia/questions', async (req, reply) => {
    const admin = requireAdmin(req);
    const input = triviaQuestionInputSchema.parse(req.body);
    const id = `adm-${randomToken(5)}`;
    const [row] = await db.insert(triviaQuestions).values({ id, ...input }).returning();
    invalidatePool();
    await audit(db, { actorUserId: admin.id, action: 'admin.trivia_question_created', targetType: 'trivia_question', targetId: id, ip: req.ip, details: { category: input.category, difficulty: input.difficulty } });
    reply.code(201);
    return { question: toAdmin(row) };
  });

  app.patch<{ Params: { id: string } }>('/api/admin/trivia/questions/:id', async (req) => {
    const admin = requireAdmin(req);
    const id = z.string().min(1).max(40).parse(req.params.id);
    const [cur] = await db.select().from(triviaQuestions).where(eq(triviaQuestions.id, id));
    if (!cur) throw notFound('Pregunta no encontrada.');
    const patch = z.record(z.string(), z.unknown()).parse(req.body ?? {});
    const merged = triviaQuestionInputSchema.parse({ ...toAdmin(cur), ...patch });
    const [row] = await db.update(triviaQuestions).set({ ...merged, updatedAt: new Date() }).where(eq(triviaQuestions.id, id)).returning();
    invalidatePool();
    await audit(db, { actorUserId: admin.id, action: 'admin.trivia_question_updated', targetType: 'trivia_question', targetId: id, ip: req.ip, details: { fields: Object.keys(patch) } });
    return { question: toAdmin(row) };
  });

  app.get<{ Querystring: { limit?: string } }>('/api/admin/trivia/runs', async (req) => {
    requireAdmin(req);
    const n = Math.min(300, Math.max(1, Number.parseInt(req.query.limit ?? '100', 10) || 100));
    const rows = await db
      .select({ id: arcadeRuns.id, userId: arcadeRuns.userId, username: users.username, guestName: arcadeRuns.guestName, hidden: arcadeRuns.hidden, score: arcadeRuns.score, stats: arcadeRuns.stats, durationMs: arcadeRuns.durationMs, finishedAt: arcadeRuns.finishedAt })
      .from(arcadeRuns)
      .leftJoin(users, eq(users.id, arcadeRuns.userId))
      .where(and(eq(arcadeRuns.gameId, GAME), inArray(arcadeRuns.status, ['verified'])))
      .orderBy(desc(arcadeRuns.finishedAt))
      .limit(n);
    return {
      runs: rows.map((r) => ({ id: r.id, name: r.username ?? r.guestName ?? '—', guest: !r.userId, hidden: r.hidden, score: r.score, correct: r.stats?.correct ?? 0, bestStreak: r.stats?.bestStreak ?? 0, durationMs: r.durationMs, finishedAt: r.finishedAt?.toISOString() ?? null })),
    };
  });

  app.patch<{ Params: { id: string } }>('/api/admin/trivia/runs/:id', async (req) => {
    const admin = requireAdmin(req);
    const id = uuid.parse(req.params.id);
    const { hidden } = z.object({ hidden: z.boolean() }).parse(req.body);
    const [row] = await db
      .update(arcadeRuns)
      .set({ hidden })
      .where(and(eq(arcadeRuns.id, id), eq(arcadeRuns.gameId, GAME)))
      .returning({ id: arcadeRuns.id, guestName: arcadeRuns.guestName, userId: arcadeRuns.userId, score: arcadeRuns.score });
    if (!row) throw notFound();
    tableCache.clear();
    await audit(db, { actorUserId: admin.id, action: hidden ? 'admin.arcade_run_hidden' : 'admin.arcade_run_shown', targetType: 'arcade_run', targetId: id, ip: req.ip, details: { game: GAME, guestName: row.guestName, userId: row.userId, score: row.score } });
    return { ok: true, hidden };
  });
}
