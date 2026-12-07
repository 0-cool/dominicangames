import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { MotoFinishResult, MotoTicket } from '@sd/shared';
import { InputRecorder, LEVELS, SIM_VERSION, createWorld, levelById, starsFor, type BikeConfig } from '@sd/moto/sim';
import { autopilot } from '../../../packages/moto/test/autopilot.ts';
import { arcadeRuns, motoGarages, users } from '../src/db/schema.ts';
import { Client, lastEmailLink, setup } from './helpers.ts';

let env: Awaited<ReturnType<typeof setup>>;
beforeAll(async () => {
  env = await setup();
});
afterAll(async () => {
  await env.done();
});

const BASE = '/api/arcade/moto-rd';
const pw = 'contraseña-segura-123';
async function newUser(name: string) {
  const c = await new Client(env.app).init();
  expect((await c.req('POST', '/api/auth/register', { email: `${name}@example.com`, username: name, password: pw, acceptTerms: true })).statusCode).toBe(201);
  const token = await lastEmailLink(c, /verificar\?token=([a-f0-9]{64})/);
  expect((await c.req('POST', '/api/auth/verify-email', { token })).statusCode).toBe(200);
  return c;
}
async function makeAdmin(name: string) {
  const c = await newUser(name);
  await env.db.update(users).set({ role: 'admin' }).where(eq(users.email, `${name}@example.com`));
  return c;
}

/** Plays a level like the browser does (test driver), recording the inputs. */
function play(levelId: string, config: BikeConfig, mode: 'drive' | 'crash' = 'drive') {
  const w = createWorld(levelId, config);
  const rec = new InputRecorder();
  while (!w.over) {
    const bits = mode === 'crash' ? 1 | 4 : autopilot(w);
    rec.set(w.ticks, bits);
    w.step(bits);
    w.events.length = 0;
  }
  return { ticks: w.ticks, stats: w.finalStats(), inputs: rec.encode(), simVersion: SIM_VERSION };
}

async function start(c: Client, levelId = 'malecon') {
  const r = await c.req('POST', `${BASE}/runs`, { levelId });
  expect(r.statusCode).toBe(201);
  return r.json() as MotoTicket;
}
/** The server refuses runs submitted faster than they could be played: move the start back in time. */
async function age(runId: string, seconds = 400) {
  await env.db.update(arcadeRuns).set({ startedAt: new Date(Date.now() - seconds * 1000) }).where(eq(arcadeRuns.id, runId));
}
async function finish(c: Client, t: MotoTicket, mode: 'drive' | 'crash' = 'drive', tamper?: (b: ReturnType<typeof play>) => void) {
  const body = play(t.levelId, t.config as BikeConfig, mode);
  tamper?.(body);
  await age(t.runId);
  const r = await c.req('POST', `${BASE}/runs/${t.runId}/finish`, { secret: t.secret, ...body });
  return { r, body };
}

describe('Moto RD — server-verified runs', () => {
  it('is published in the catalog with guest play', async () => {
    const games = (await new Client(env.app).req('GET', '/api/platform/games')).json().games as { id: string; playable: boolean; status: string }[];
    expect(games.find((g) => g.id === 'moto-rd')).toMatchObject({ playable: true, status: 'published' });
  });

  it('a guest finishes a route: the server replays it, gives stars and lets them join the ranking', async () => {
    const g = await new Client(env.app).init();
    const t = await start(g);
    expect(t.config).toEqual({ bike: 'pasola', upgrades: { motor: 0, suspension: 0, gomas: 0 } });
    const { r, body } = await finish(g, t);
    expect(r.statusCode).toBe(200);
    const res = r.json() as MotoFinishResult;
    const sec = body.stats.ticks / 120;
    expect(res).toMatchObject({ status: 'verified', finished: true, stars: starsFor(levelById('malecon')!, sec), needsName: true, coins: null });
    expect(res.timeMs).toBe(Math.round((body.stats.ticks * 1000) / 120));
    expect(res.coinsEarned).toBeGreaterThan(0);
    const n = await g.req('POST', `${BASE}/runs/${t.runId}/name`, { secret: t.secret, guestName: 'Pasolero' });
    expect(n.statusCode).toBe(200);
    expect(n.json().rank).toBeGreaterThanOrEqual(1);
    const board = (await g.req('GET', `${BASE}/leaderboard?level=malecon&period=day`)).json();
    expect(board.entries.some((e: { name: string; guest: boolean }) => e.name === 'Pasolero' && e.guest)).toBe(true);
    // the same run cannot be submitted twice
    expect((await g.req('POST', `${BASE}/runs/${t.runId}/finish`, { secret: t.secret, ...body })).statusCode).toBe(409);
  });

  it('rejects tampered results, impossible speed, bad inputs, wrong secrets and old versions', async () => {
    const g = await new Client(env.app).init();
    const t1 = await start(g);
    const { r: tampered } = await finish(g, t1, 'drive', (b) => (b.stats.coins += 5));
    expect(tampered.json()).toMatchObject({ status: 'rejected', reasons: ['replay_mismatch'] });
    // a faster time than the inputs give
    const t2 = await start(g);
    const { r: faster } = await finish(g, t2, 'drive', (b) => {
      b.ticks -= 120;
      b.stats.ticks -= 120;
    });
    expect(faster.json().status).toBe('rejected');
    // submitted sooner than it could have been played
    const t3 = await start(g);
    const body = play('malecon', t3.config as BikeConfig);
    const quick = await g.req('POST', `${BASE}/runs/${t3.runId}/finish`, { secret: t3.secret, ...body });
    expect(quick.json().reasons).toContain('too_fast');
    const t4 = await start(g);
    expect((await g.req('POST', `${BASE}/runs/${t4.runId}/finish`, { secret: 'x'.repeat(48), ...body })).statusCode).toBe(404);
    expect((await g.req('POST', `${BASE}/runs/${t4.runId}/finish`, { secret: t4.secret, ...body, simVersion: SIM_VERSION + 1 })).json().error).toBe('old_version');
    expect((await g.req('POST', `${BASE}/runs/${t4.runId}/finish`, { secret: t4.secret, ...body, inputs: [-5] })).statusCode).toBe(400);
    expect((await g.req('POST', `${BASE}/runs`, { levelId: 'no-existe' })).statusCode).toBe(404);
    const [row] = await env.db.select({ status: arcadeRuns.status }).from(arcadeRuns).where(eq(arcadeRuns.id, t1.runId));
    expect(row.status).toBe('rejected');
  });

  it('a crash still pays the coins collected but gives no time or ranking', async () => {
    const p = await newUser('moto_crasher');
    const t = await start(p);
    const { r } = await finish(p, t, 'crash');
    const res = r.json() as MotoFinishResult;
    expect(res).toMatchObject({ status: 'verified', finished: false, timeMs: null, stars: 0, rank: null, needsName: false });
    expect(res.coins).toBe(res.coinsEarned);
  });

  it('accounts: routes unlock with stars, coins go to the garage and upgrades change the bike the server issues', async () => {
    const p = await newUser('moto_player');
    // route 2 needs one star
    expect((await p.req('POST', `${BASE}/runs`, { levelId: 'jarabacoa' })).json().error).toBe('level_locked');
    const t = await start(p);
    const res = (await finish(p, t)).r.json() as MotoFinishResult;
    expect(res).toMatchObject({ status: 'verified', finished: true, newRecord: true, previousBestMs: null, needsName: false, newStars: true });
    expect(res.unlocked.map((u) => u.id)).toContain('moto_primera_ruta');
    expect(res.coins).toBe(res.coinsEarned);
    expect(res.rank).toBeGreaterThanOrEqual(1);
    expect((await p.req('POST', `${BASE}/runs`, { levelId: 'jarabacoa' })).statusCode).toBe(201);

    // the garage
    const me = (await p.req('GET', `${BASE}/me`)).json();
    expect(me.levels.malecon.stars).toBe(res.stars);
    expect(me.garage.coins).toBe(res.coinsEarned);
    await env.db.update(motoGarages).set({ coins: 100 }).where(sql`user_id = (select id from users where username = 'moto_player')`);
    const up = await p.req('POST', `${BASE}/garage/upgrade`, { part: 'motor' });
    expect(up.json().garage).toMatchObject({ coins: 20, upgrades: { motor: 1, suspension: 0, gomas: 0 } });
    expect((await p.req('POST', `${BASE}/garage/upgrade`, { part: 'motor' })).json().error).toBe('not_enough_coins');
    expect((await p.req('POST', `${BASE}/garage/upgrade`, { part: 'turbo' })).statusCode).toBe(400);
    // bikes need stars, paints need coins
    expect((await p.req('POST', `${BASE}/garage/bike`, { bike: 'cross' })).json().error).toBe('bike_locked');
    expect((await p.req('POST', `${BASE}/garage/paint`, { paint: 'rosado' })).json().error).toBe('not_enough_coins');
    expect((await p.req('POST', `${BASE}/garage/paint`, { paint: 'azul' })).json().garage.paint).toBe('azul');
    // the next run is played (and replayed) with the upgraded engine
    const t2 = await start(p);
    expect(t2.config).toEqual({ bike: 'pasola', upgrades: { motor: 1, suspension: 0, gomas: 0 } });
    const res2 = (await finish(p, t2)).r.json() as MotoFinishResult;
    expect(res2.status).toBe('verified');
    expect(res2.previousBestMs).toBe(res.timeMs);
    // achievements and dashboard
    const dash = (await p.req('GET', '/api/platform/dashboard')).json();
    const ids = (dash.achievements.list as { id: string; unlockedAt: string | null }[]).filter((a) => a.unlockedAt).map((a) => a.id);
    expect(ids).toEqual(expect.arrayContaining(['moto_primera_ruta', 'moto_mecanico']));
    // the garage needs an account
    const guest = await new Client(env.app).init();
    expect((await guest.req('POST', `${BASE}/garage/upgrade`, { part: 'motor' })).statusCode).toBe(401);
    expect((await guest.req('GET', `${BASE}/me`)).statusCode).toBe(401);
  });

  it('a stolen ticket cannot be finished by another account', async () => {
    const owner = await newUser('moto_owner');
    const thief = await newUser('moto_thief');
    const t = await start(owner);
    const body = play('malecon', t.config as BikeConfig);
    await age(t.runId);
    expect((await thief.req('POST', `${BASE}/runs/${t.runId}/finish`, { secret: t.secret, ...body })).statusCode).toBe(403);
  });

  it('orders a level ranking by time (then earliest)', async () => {
    const now = Date.now();
    const mk = (name: string, ms: number, minsAgo: number) => ({
      gameId: 'moto-rd',
      guestName: name,
      seed: 1,
      simVersion: SIM_VERSION,
      secretHash: 'x'.repeat(64),
      status: 'verified',
      durationMs: ms,
      stats: { finished: 1, stars: 3 },
      state: { levelId: 'samana', config: { bike: 'pasola', upgrades: {} } },
      finishedAt: new Date(now - minsAgo * 60_000),
    });
    await env.db.insert(arcadeRuns).values([mk('RapidoC', 30_000, 1), mk('RapidoA', 20_000, 3), mk('RapidoB', 30_000, 5)]);
    const entries = (await new Client(env.app).req('GET', `${BASE}/leaderboard?level=samana&limit=3`)).json().entries as { name: string; timeMs: number }[];
    expect(entries.map((e) => e.name)).toEqual(['RapidoA', 'RapidoB', 'RapidoC']);
    expect((await new Client(env.app).req('GET', `${BASE}/leaderboard?level=nada`)).statusCode).toBe(404);
  });

  it('admin moderation is authorized on the server', async () => {
    const admin = await makeAdmin('moto_admin');
    const user = await newUser('moto_user');
    expect((await user.req('GET', '/api/admin/moto/runs')).statusCode).toBe(403);
    const runs = (await admin.req('GET', '/api/admin/moto/runs')).json().runs as { id: string; name: string }[];
    const target = runs.find((r) => r.name === 'Pasolero')!;
    expect((await user.req('PATCH', `/api/admin/moto/runs/${target.id}`, { hidden: true })).statusCode).toBe(403);
    expect((await admin.req('PATCH', `/api/admin/moto/runs/${target.id}`, { hidden: true })).statusCode).toBe(200);
    const board = (await admin.req('GET', `${BASE}/leaderboard?level=malecon&limit=100`)).json();
    expect(board.entries.some((e: { name: string }) => e.name === 'Pasolero')).toBe(false);
    expect(LEVELS.length).toBe(8);
  });
});
