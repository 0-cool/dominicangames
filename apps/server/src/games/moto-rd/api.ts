import { randomInt } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, desc, eq, gt, isNull, ne, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import {
  MOTO_GAME_ID,
  guestNameSchema,
  motoBikeSchema,
  motoFinishSchema,
  motoPaintSchema,
  motoStartSchema,
  motoUpgradeSchema,
  type MotoFinishResult,
  type MotoGarage,
  type MotoLeaderboard,
  type MotoLeaderboardEntry,
  type MotoPeriod,
  type MotoProgress,
  type MotoTicket,
} from '@sd/shared';
import { BIKES, MAX_LEVEL, PAINTS, SIM_VERSION, STOCK_CONFIG, UPGRADE_PRICES, levelById, replayRun, sameResult, starsFor, validConfig, type BikeConfig, type BikeId } from '@sd/moto/sim';
import type { Ctx } from '../../app.ts';
import type { DB } from '../../db/index.ts';
import { arcadeRuns, motoGarages, userAchievements, users } from '../../db/schema.ts';
import { HttpError, badRequest, conflict, forbidden, notFound, unauthorized } from '../../lib/errors.ts';
import { hmacSha256, randomToken, safeEqual, sha256 } from '../../lib/crypto.ts';
import { limit } from '../../lib/limits.ts';
import { requireAdmin, type AuthUser } from '../../plugins/security.ts';
import { isPlayable, type GameRow } from '../../platform/catalog.ts';
import { syncAchievements } from '../../platform/achievements.ts';
import { audit } from '../../services/audit.ts';
import { nickProblem } from '../el-tapon/names.ts';

const GAME = MOTO_GAME_ID;
const uuid = z.uuid();
const TABLE_LIMIT = 100;
/** Coins a single run can give (finish bonus + coins + tricks). */
const MAX_RUN_COINS = 400;

interface RunState {
  levelId: string;
  config: BikeConfig;
  guestName?: string | null;
}

async function access(req: FastifyRequest, ctx: Ctx): Promise<{ user: AuthUser | null; game: GameRow }> {
  const user = req.user;
  if (user?.status === 'suspended') throw forbidden('suspended', 'Tu cuenta está suspendida. Contacta a soporte.');
  const game = await ctx.catalog.get(GAME);
  if (game && (user ? isPlayable(game, user) : game.guestPlay && isPlayable(game, null))) return { user, game };
  if (game && !user && game.status === 'published' && game.launchPath) throw unauthorized('Inicia sesión para jugar.');
  throw forbidden('game_unavailable', 'Este juego todavía no está disponible.');
}

export const coinsForRun = (s: { finished: boolean; coins: number; trickPoints: number }, stars: number) =>
  Math.min(MAX_RUN_COINS, s.coins + Math.floor(s.trickPoints / 100) + (s.finished ? 10 * stars : 0));

const STOCK_GARAGE: MotoGarage = { coins: 0, bike: 'pasola', bikes: ['pasola'], upgrades: { motor: 0, suspension: 0, gomas: 0 }, paint: 'rojo', paints: ['rojo', 'azul'] };

export async function garageOf(db: DB, userId: string): Promise<MotoGarage> {
  const [g] = await db.select().from(motoGarages).where(eq(motoGarages.userId, userId));
  return g ? { coins: g.coins, bike: g.bike, bikes: g.bikes, upgrades: g.upgrades, paint: g.paint, paints: g.paints } : { ...STOCK_GARAGE, upgrades: { ...STOCK_GARAGE.upgrades } };
}

/** Best result (min time, max stars) per level for an account. */
export async function levelBests(db: DB, userId: string): Promise<Record<string, { stars: number; bestMs: number | null }>> {
  const r = await db.execute<{ level: string; stars: number | null; best: number | null }>(sql`
    select state->>'levelId' as level, max((stats->>'stars')::int) as stars,
      min(duration_ms) filter (where (stats->>'finished')::int = 1) as best
    from arcade_runs where game_id = ${GAME} and user_id = ${userId} and status = 'verified'
    group by 1`);
  const out: Record<string, { stars: number; bestMs: number | null }> = {};
  for (const row of r.rows) out[row.level] = { stars: Number(row.stars ?? 0), bestMs: row.best === null ? null : Number(row.best) };
  return out;
}

// ───────────── per-level rankings: best finished time per player ─────────────

function periodFilter(period: MotoPeriod): SQL {
  if (period === 'week') return sql`and r.finished_at > now() - interval '7 days'`;
  if (period === 'day') return sql`and (r.finished_at at time zone 'America/Santo_Domingo')::date = (now() at time zone 'America/Santo_Domingo')::date`;
  return sql``;
}

function bestsSql(levelId: string, period: MotoPeriod): SQL {
  return sql`
    select distinct on (x.pk) x.pk, x.user_id, x.guest_name, x.ms, x.bike, x.finished_at
    from (
      select coalesce(r.user_id::text, 'g:' || lower(r.guest_name)) as pk, r.user_id, r.guest_name, r.duration_ms as ms,
        r.state->'config'->>'bike' as bike, r.finished_at
      from arcade_runs r
      left join users u on u.id = r.user_id
      where r.game_id = ${GAME} and r.status = 'verified' and not r.hidden
        and (r.stats->>'finished')::int = 1 and r.state->>'levelId' = ${levelId}
        and (r.user_id is null or (u.show_in_rankings and u.status = 'active'))
        and (r.user_id is not null or r.guest_name is not null)
        ${periodFilter(period)}
    ) x
    order by x.pk, x.ms asc, x.finished_at asc`;
}

interface BestRow extends Record<string, unknown> {
  user_id: string | null;
  guest_name: string | null;
  ms: number;
  bike: string | null;
  finished_at: Date | string;
  username: string | null;
  avatar: string | null;
}

export async function motoTable(db: DB, levelId: string, period: MotoPeriod, n: number): Promise<MotoLeaderboardEntry[]> {
  const r = await db.execute<BestRow>(sql`select b.*, u.username, u.avatar from (${bestsSql(levelId, period)}) b left join users u on u.id = b.user_id order by b.ms asc, b.finished_at asc limit ${n}`);
  return r.rows.map((row, i) => ({
    rank: i + 1,
    name: row.user_id ? (row.username ?? '—') : (row.guest_name ?? '—'),
    avatar: row.user_id ? row.avatar : null,
    guest: !row.user_id,
    timeMs: Number(row.ms),
    bike: row.bike ?? 'pasola',
    at: new Date(row.finished_at).toISOString(),
  }));
}

async function bestEntry(db: DB, who: { userId: string | null; guestName: string | null }, levelId: string, period: MotoPeriod, exclude?: string) {
  const r = await db.execute<{ ms: number; finished_at: Date | string }>(sql`
    select r.duration_ms as ms, r.finished_at from arcade_runs r
    where r.game_id = ${GAME} and r.status = 'verified' and not r.hidden and (r.stats->>'finished')::int = 1
      and r.state->>'levelId' = ${levelId}
      and ${who.userId ? sql`r.user_id = ${who.userId}` : sql`r.user_id is null and lower(r.guest_name) = lower(${who.guestName ?? ''})`}
      ${exclude ? sql`and r.id <> ${exclude}` : sql``}
      ${periodFilter(period)}
    order by r.duration_ms asc, r.finished_at asc limit 1`);
  const row = r.rows[0];
  return row ? { ms: Number(row.ms), at: new Date(row.finished_at) } : null;
}

async function rankOf(db: DB, levelId: string, period: MotoPeriod, e: { ms: number; at: Date }): Promise<number> {
  const r = await db.execute<{ n: number }>(sql`
    select count(*)::int as n from (${bestsSql(levelId, period)}) b
    where b.ms < ${e.ms} or (b.ms = ${e.ms} and b.finished_at < ${e.at.toISOString()}::timestamptz)`);
  return Number(r.rows[0]?.n ?? 0) + 1;
}

export interface MotoRules {
  readonly achievements: readonly { id: string; title: string; points: number }[];
}

/**
 * Moto RD API. A run is registered first (level + the bike from the player's garage, decided by the server), played
 * in the browser and submitted once with its inputs; the server replays it tick by tick and only a run whose
 * replay gives exactly the claimed result counts (time, stars, coins, tricks). Accounts keep a garage of coins and
 * upgrades; guests play with the stock pasola and can put a nickname in the level rankings.
 */
export function registerMotoApi(app: FastifyInstance, ctx: Ctx, rules: MotoRules) {
  const { db, cfg } = ctx;
  const ipHash = (req: FastifyRequest) => hmacSha256(cfg.CSRF_SECRET, `arcade-ip:${req.ip}`);
  const cache = new Map<string, { at: number; entries: MotoLeaderboardEntry[] }>();

  async function playerConfig(userId: string | null): Promise<BikeConfig> {
    if (!userId) return { bike: STOCK_CONFIG.bike, upgrades: { ...STOCK_CONFIG.upgrades } };
    const g = await garageOf(db, userId);
    const cfg: BikeConfig = { bike: g.bike as BikeId, upgrades: { motor: g.upgrades.motor ?? 0, suspension: g.upgrades.suspension ?? 0, gomas: g.upgrades.gomas ?? 0 } };
    return validConfig(cfg) ? cfg : { bike: 'pasola', upgrades: { motor: 0, suspension: 0, gomas: 0 } };
  }

  app.post('/api/arcade/moto-rd/runs', { config: limit(cfg, 60, '1 minute') }, async (req, reply): Promise<MotoTicket> => {
    const { user } = await access(req, ctx);
    const { levelId } = motoStartSchema.parse(req.body);
    const level = levelById(levelId);
    if (!level) throw notFound('Ruta no encontrada.');
    const ip = ipHash(req);
    const [recent] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(arcadeRuns)
      .where(and(eq(arcadeRuns.ipHash, ip), eq(arcadeRuns.gameId, GAME), gt(arcadeRuns.startedAt, new Date(Date.now() - 3600_000))));
    if ((recent?.n ?? 0) >= Math.ceil(400 * cfg.RATE_LIMIT_SCALE)) throw new HttpError(429, 'rate_limited', 'Demasiadas partidas seguidas. Descansa un momento.');
    // accounts: routes unlock with stars (guests unlock them on their device)
    if (user && level.unlock > 0) {
      const bests = await levelBests(db, user.id);
      const stars = Object.values(bests).reduce((s, l) => s + l.stars, 0);
      if (stars < level.unlock) throw forbidden('level_locked', `Necesitas ${level.unlock} estrellas para esta ruta.`);
    }
    const config = await playerConfig(user?.id ?? null);
    const secret = randomToken(24);
    const state: RunState = { levelId, config };
    const [row] = await db
      .insert(arcadeRuns)
      .values({ gameId: GAME, userId: user?.id ?? null, seed: randomInt(1, 2 ** 31 - 1), simVersion: SIM_VERSION, secretHash: sha256(secret), ipHash: ip, state: state as unknown as Record<string, unknown> })
      .returning({ id: arcadeRuns.id });
    reply.code(201);
    return { runId: row.id, secret, levelId, config, simVersion: SIM_VERSION };
  });

  app.post<{ Params: { id: string } }>('/api/arcade/moto-rd/runs/:id/finish', { bodyLimit: 1024 * 1024, config: limit(cfg, 60, '1 minute') }, async (req): Promise<MotoFinishResult> => {
    if (!uuid.safeParse(req.params.id).success) throw notFound('Partida no encontrada.');
    const body = motoFinishSchema.parse(req.body);
    await access(req, ctx);
    const [run] = await db.select().from(arcadeRuns).where(and(eq(arcadeRuns.id, req.params.id), eq(arcadeRuns.gameId, GAME)));
    if (!run || !run.state || !safeEqual(sha256(body.secret), run.secretHash)) throw notFound('Partida no encontrada.');
    if (run.userId && req.user?.id !== run.userId) throw forbidden('not_your_run', 'Esta partida es de otra cuenta.');
    if (run.status !== 'started') throw conflict('already_finished', 'Esta partida ya se guardó.');
    if (body.simVersion !== run.simVersion || run.simVersion !== SIM_VERSION) throw conflict('old_version', 'Hay una versión nueva de Moto RD. Recarga la página para que tus próximas partidas cuenten.');
    const state = run.state as unknown as RunState;
    const level = levelById(state.levelId);
    if (!level) throw notFound('Ruta no encontrada.');

    // the server replays the run with the bike it issued
    const reasons: string[] = [];
    const elapsed = Date.now() - run.startedAt.getTime();
    const playedMs = (body.ticks * 1000) / 120;
    if (elapsed < playedMs * 0.9) reasons.push('too_fast');
    if (elapsed > 6 * 3600_000) reasons.push('expired');
    const replay = replayRun(state.levelId, state.config, body.inputs, body.ticks);
    if (!replay) reasons.push('bad_inputs');
    else {
      if (!sameResult(replay, { ticks: body.ticks, stats: body.stats })) reasons.push('replay_mismatch');
      if (!replay.stats.finished && !replay.stats.crashed) reasons.push('unfinished');
    }
    const s = body.stats;
    const timeMs = s.finished ? Math.round((s.ticks * 1000) / 120) : null;
    const stars = s.finished && timeMs !== null ? starsFor(level, timeMs / 1000) : 0;
    const coinsEarned = reasons.length ? 0 : coinsForRun(s, stars);
    const statsRow: Record<string, number> = {
      finished: s.finished ? 1 : 0,
      crashed: s.crashed ? 1 : 0,
      stars,
      coins: s.coins,
      coinsEarned,
      trickPoints: s.trickPoints,
      tricks: s.tricks,
      flips: s.flips,
      bestJumpFlips: s.bestJumpFlips,
      longestWheelieMs: s.longestWheelieMs,
      longestAirMs: s.longestAirMs,
    };
    const finishedAt = new Date();
    const base = { score: s.trickPoints, durationMs: timeMs ?? Math.round(playedMs), stats: statsRow, finishedAt };
    const who = { userId: run.userId, guestName: null as string | null };
    if (reasons.length) {
      await db.update(arcadeRuns).set({ ...base, status: 'rejected', rejectReasons: reasons }).where(eq(arcadeRuns.id, run.id));
      req.log.warn({ runId: run.id, reasons }, 'moto-rd run rejected');
      return { status: 'rejected', reasons, finished: false, timeMs: null, stars: 0, bestStars: 0, newStars: false, bestMs: null, previousBestMs: null, newRecord: false, coinsEarned: 0, coins: null, rank: null, weekRank: null, dayRank: null, unlocked: [], needsName: false };
    }

    const prevBest = run.userId ? await bestEntry(db, who, state.levelId, 'all') : null;
    const prevStars = run.userId ? ((await levelBests(db, run.userId))[state.levelId]?.stars ?? 0) : 0;
    let coins: number | null = null;
    await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(arcadeRuns)
        .set({ ...base, status: 'verified', verifiedAt: finishedAt })
        .where(and(eq(arcadeRuns.id, run.id), eq(arcadeRuns.status, 'started')))
        .returning({ id: arcadeRuns.id });
      if (!updated) throw conflict('already_finished', 'Esta partida ya se guardó.');
      if (run.userId && coinsEarned > 0) {
        const [g] = await tx
          .insert(motoGarages)
          .values({ userId: run.userId, coins: coinsEarned, earned: coinsEarned })
          .onConflictDoUpdate({ target: motoGarages.userId, set: { coins: sql`${motoGarages.coins} + ${coinsEarned}`, earned: sql`${motoGarages.earned} + ${coinsEarned}`, updatedAt: new Date() } })
          .returning({ coins: motoGarages.coins });
        coins = g.coins;
      }
    });
    if (run.userId && coins === null) coins = (await garageOf(db, run.userId)).coins;
    cache.clear();

    let unlocked: MotoFinishResult['unlocked'] = [];
    if (run.userId) unlocked = await syncUnlocks(run.userId, req);
    let rank: number | null = null;
    let weekRank: number | null = null;
    let dayRank: number | null = null;
    const visible = run.userId ? (req.user?.showInRankings ?? false) : false;
    if (s.finished && run.userId && visible) [rank, weekRank, dayRank] = await ranksFor(who, state.levelId);
    const best = run.userId ? await bestEntry(db, who, state.levelId, 'all') : timeMs !== null ? { ms: timeMs, at: finishedAt } : null;
    return {
      status: 'verified',
      finished: s.finished,
      timeMs,
      stars,
      bestStars: Math.max(prevStars, stars),
      newStars: stars > prevStars,
      bestMs: best?.ms ?? null,
      previousBestMs: prevBest?.ms ?? null,
      newRecord: timeMs !== null && (prevBest === null || timeMs < prevBest.ms),
      coinsEarned,
      coins,
      rank,
      weekRank,
      dayRank,
      unlocked,
      needsName: !run.userId && s.finished,
    };
  });

  async function ranksFor(who: { userId: string | null; guestName: string | null }, levelId: string): Promise<[number | null, number | null, number | null]> {
    const out: (number | null)[] = [];
    for (const p of ['all', 'week', 'day'] as const) {
      const e = await bestEntry(db, who, levelId, p);
      out.push(e ? await rankOf(db, levelId, p, e) : null);
    }
    return out as [number | null, number | null, number | null];
  }

  async function syncUnlocks(userId: string, req: FastifyRequest): Promise<MotoFinishResult['unlocked']> {
    try {
      const before = new Set((await db.select({ id: userAchievements.achievementId }).from(userAchievements).where(eq(userAchievements.userId, userId))).map((r) => r.id));
      await syncAchievements(db, ctx.modules, userId);
      const after = await db.select({ id: userAchievements.achievementId }).from(userAchievements).where(eq(userAchievements.userId, userId));
      const fresh = new Set(after.map((r) => r.id).filter((id) => !before.has(id)));
      return rules.achievements.filter((a) => fresh.has(a.id)).map((a) => ({ id: a.id, title: a.title, points: a.points }));
    } catch (err) {
      req.log.error({ err }, 'moto-rd: achievements sync failed');
      return [];
    }
  }

  /** Guests: a nickname for the level ranking, after a finished run. */
  app.post<{ Params: { id: string } }>('/api/arcade/moto-rd/runs/:id/name', { config: limit(cfg, 20, '1 minute') }, async (req) => {
    if (!uuid.safeParse(req.params.id).success) throw notFound('Partida no encontrada.');
    const body = z.object({ secret: z.string().min(20).max(100), guestName: guestNameSchema }).parse(req.body);
    const [run] = await db.select().from(arcadeRuns).where(and(eq(arcadeRuns.id, req.params.id), eq(arcadeRuns.gameId, GAME)));
    if (!run || !safeEqual(sha256(body.secret), run.secretHash)) throw notFound('Partida no encontrada.');
    if (run.userId) throw conflict('account_run', 'Las partidas con cuenta aparecen con tu nombre de usuario.');
    if (run.status !== 'verified' || !run.stats?.finished) throw conflict('run_not_finished', 'Solo las rutas terminadas entran en el ranking.');
    if (run.guestName) throw conflict('name_already_set', 'Esta partida ya tiene apodo.');
    const problem = nickProblem(body.guestName);
    if (problem) throw badRequest('guest_name_invalid', problem === 'reserved' ? 'Ese apodo está reservado. Elige otro.' : 'Ese apodo no está permitido. Elige otro.');
    const [taken] = await db.select({ id: users.id }).from(users).where(sql`lower(${users.username}) = lower(${body.guestName})`);
    if (taken) throw conflict('guest_name_taken', 'Ese apodo es el nombre de una cuenta registrada. Elige otro o entra con tu cuenta.');
    const [u] = await db.update(arcadeRuns).set({ guestName: body.guestName }).where(and(eq(arcadeRuns.id, run.id), isNull(arcadeRuns.guestName))).returning({ id: arcadeRuns.id });
    if (!u) throw conflict('name_already_set', 'Esta partida ya tiene apodo.');
    cache.clear();
    const levelId = (run.state as unknown as RunState).levelId;
    const [rank, weekRank, dayRank] = await ranksFor({ userId: null, guestName: body.guestName }, levelId);
    return { ok: true, rank, weekRank, dayRank };
  });

  app.get<{ Querystring: { level?: string; period?: string; limit?: string } }>('/api/arcade/moto-rd/leaderboard', { config: limit(cfg, 120, '1 minute') }, async (req): Promise<MotoLeaderboard> => {
    const levelId = req.query.level ?? '';
    if (!levelById(levelId)) throw notFound('Ruta no encontrada.');
    const period: MotoPeriod = req.query.period === 'week' ? 'week' : req.query.period === 'day' ? 'day' : 'all';
    const n = Math.min(TABLE_LIMIT, Math.max(1, Number.parseInt(req.query.limit ?? '10', 10) || 10));
    const key = `${levelId}:${period}:${n}`;
    let hit = cache.get(key);
    if (!hit || Date.now() - hit.at > 5000) {
      hit = { at: Date.now(), entries: await motoTable(db, levelId, period, n) };
      cache.set(key, hit);
    }
    let me: MotoLeaderboard['me'] = null;
    if (req.user) {
      const e = await bestEntry(db, { userId: req.user.id, guestName: null }, levelId, period);
      if (e) me = { bestMs: e.ms, rank: req.user.showInRankings ? await rankOf(db, levelId, period, e) : null };
    }
    return { levelId, period, entries: hit.entries, me };
  });

  app.get('/api/arcade/moto-rd/me', { config: limit(cfg, 120, '1 minute') }, async (req): Promise<MotoProgress> => {
    if (!req.user) throw unauthorized();
    const [levels, garage] = await Promise.all([levelBests(db, req.user.id), garageOf(db, req.user.id)]);
    return { levels, totalStars: Object.values(levels).reduce((s, l) => s + l.stars, 0), garage };
  });

  // ───────────── garage (accounts) ─────────────

  /** Runs a garage change on the locked row (created on first use). */
  async function withGarage(userId: string, fn: (g: typeof motoGarages.$inferSelect) => Partial<typeof motoGarages.$inferInsert>): Promise<MotoGarage> {
    return db.transaction(async (tx) => {
      await tx.insert(motoGarages).values({ userId }).onConflictDoNothing();
      const [g] = await tx.select().from(motoGarages).where(eq(motoGarages.userId, userId)).for('update');
      const patch = fn(g);
      const [n] = await tx
        .update(motoGarages)
        .set({ ...patch, updatedAt: new Date() })
        .where(eq(motoGarages.userId, userId))
        .returning();
      return { coins: n.coins, bike: n.bike, bikes: n.bikes, upgrades: n.upgrades, paint: n.paint, paints: n.paints };
    });
  }

  const needUser = (req: FastifyRequest) => {
    if (!req.user) throw unauthorized('Crea tu cuenta o entra para usar el taller.');
    if (req.user.status === 'suspended') throw forbidden('suspended', 'Tu cuenta está suspendida. Contacta a soporte.');
    return req.user;
  };
  const noCoins = () => conflict('not_enough_coins', 'No te alcanzan las monedas.');

  app.post('/api/arcade/moto-rd/garage/upgrade', { config: limit(cfg, 60, '1 minute') }, async (req) => {
    const user = needUser(req);
    await access(req, ctx);
    const { part } = motoUpgradeSchema.parse(req.body);
    const garage = await withGarage(user.id, (g) => {
      const lvl = g.upgrades[part] ?? 0;
      if (lvl >= MAX_LEVEL) throw conflict('max_level', 'Esa pieza ya está al máximo.');
      const price = UPGRADE_PRICES[lvl];
      if (g.coins < price) throw noCoins();
      const upgrades = { ...g.upgrades, [part]: lvl + 1 };
      return { coins: g.coins - price, upgrades, firstUpgradeAt: g.firstUpgradeAt ?? new Date(), maxedAt: g.maxedAt ?? (lvl + 1 === MAX_LEVEL ? new Date() : null) };
    });
    void syncUnlocks(user.id, req);
    return { garage };
  });

  app.post('/api/arcade/moto-rd/garage/bike', { config: limit(cfg, 60, '1 minute') }, async (req) => {
    const user = needUser(req);
    await access(req, ctx);
    const { bike } = motoBikeSchema.parse(req.body);
    const def = BIKES[bike as BikeId];
    if (!def) throw notFound('Motor no encontrado.');
    const stars = Object.values(await levelBests(db, user.id)).reduce((s, l) => s + l.stars, 0);
    const garage = await withGarage(user.id, (g) => {
      if (g.bikes.includes(bike)) return { bike };
      if (stars < def.stars) throw forbidden('bike_locked', `Necesitas ${def.stars} estrellas para comprar ${def.name}.`);
      if (g.coins < def.price) throw noCoins();
      return { coins: g.coins - def.price, bikes: [...g.bikes, bike], bike };
    });
    return { garage };
  });

  app.post('/api/arcade/moto-rd/garage/paint', { config: limit(cfg, 60, '1 minute') }, async (req) => {
    const user = needUser(req);
    await access(req, ctx);
    const { paint } = motoPaintSchema.parse(req.body);
    const def = PAINTS.find((p) => p.id === paint);
    if (!def) throw notFound('Pintura no encontrada.');
    const garage = await withGarage(user.id, (g) => {
      if (g.paints.includes(paint)) return { paint };
      if (g.coins < def.price) throw noCoins();
      return { coins: g.coins - def.price, paints: [...g.paints, paint], paint };
    });
    return { garage };
  });

  // ───────────── administration: moderation of the rankings ─────────────
  app.get<{ Querystring: { limit?: string } }>('/api/admin/moto/runs', async (req) => {
    requireAdmin(req);
    const n = Math.min(300, Math.max(1, Number.parseInt(req.query.limit ?? '100', 10) || 100));
    const rows = await db
      .select({ id: arcadeRuns.id, userId: arcadeRuns.userId, username: users.username, guestName: arcadeRuns.guestName, status: arcadeRuns.status, hidden: arcadeRuns.hidden, durationMs: arcadeRuns.durationMs, stats: arcadeRuns.stats, state: arcadeRuns.state, reasons: arcadeRuns.rejectReasons, finishedAt: arcadeRuns.finishedAt })
      .from(arcadeRuns)
      .leftJoin(users, eq(users.id, arcadeRuns.userId))
      .where(and(eq(arcadeRuns.gameId, GAME), ne(arcadeRuns.status, 'started')))
      .orderBy(desc(arcadeRuns.finishedAt))
      .limit(n);
    return {
      runs: rows.map((r) => ({
        id: r.id,
        name: r.username ?? r.guestName ?? '—',
        guest: !r.userId,
        status: r.status,
        hidden: r.hidden,
        levelId: (r.state as unknown as RunState | null)?.levelId ?? '—',
        finished: !!r.stats?.finished,
        timeMs: r.stats?.finished ? r.durationMs : null,
        stars: r.stats?.stars ?? 0,
        trickPoints: r.stats?.trickPoints ?? 0,
        reasons: r.reasons,
        finishedAt: r.finishedAt?.toISOString() ?? null,
      })),
    };
  });

  app.patch<{ Params: { id: string } }>('/api/admin/moto/runs/:id', async (req) => {
    const admin = requireAdmin(req);
    const id = uuid.parse(req.params.id);
    const { hidden } = z.object({ hidden: z.boolean() }).parse(req.body);
    const [row] = await db.update(arcadeRuns).set({ hidden }).where(and(eq(arcadeRuns.id, id), eq(arcadeRuns.gameId, GAME))).returning({ id: arcadeRuns.id, guestName: arcadeRuns.guestName, userId: arcadeRuns.userId });
    if (!row) throw notFound();
    cache.clear();
    await audit(db, { actorUserId: admin.id, action: hidden ? 'admin.arcade_run_hidden' : 'admin.arcade_run_shown', targetType: 'arcade_run', targetId: id, ip: req.ip, details: { game: GAME, guestName: row.guestName, userId: row.userId } });
    return { ok: true, hidden };
  });
}

