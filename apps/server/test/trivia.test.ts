import { eq, inArray, notInArray, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TriviaAnswerResponse, TriviaQuestionView, TriviaResult, TriviaStartResponse } from '@sd/shared';
import { arcadeRuns, triviaQuestions, users } from '../src/db/schema.ts';
import { Client, lastEmailLink, setup } from './helpers.ts';

let env: Awaited<ReturnType<typeof setup>>;
beforeAll(async () => {
  env = await setup();
});
afterAll(async () => {
  // leave the bank as the seed made it, whatever a failed test changed
  await env.db.update(triviaQuestions).set({ active: true }).where(sql`id not like 'adm-%'`);
  await env.db.delete(triviaQuestions).where(sql`id like 'adm-%'`);
  await env.done();
});

const BASE = '/api/arcade/que-tan-dominicano';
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

/** The displayed position of the right answer, read from the server's own state (what a perfect player would pick). */
async function rightChoice(runId: string, seq: number): Promise<number> {
  const [run] = await env.db.select({ state: arcadeRuns.state }).from(arcadeRuns).where(eq(arcadeRuns.id, runId));
  const asked = (run.state as { asked: { q: string; o: number[] }[] }).asked[seq - 1];
  const [q] = await env.db.select({ answerIndex: triviaQuestions.answerIndex }).from(triviaQuestions).where(eq(triviaQuestions.id, asked.q));
  return asked.o.indexOf(q.answerIndex);
}

interface Run {
  runId: string;
  secret: string;
  q: TriviaQuestionView;
}
async function start(c: Client): Promise<Run> {
  const r = await c.req('POST', `${BASE}/runs`);
  expect(r.statusCode).toBe(201);
  const b = r.json() as TriviaStartResponse;
  return { runId: b.runId, secret: b.secret, q: b.question };
}
async function answer(c: Client, run: Run, right: boolean) {
  const good = await rightChoice(run.runId, run.q.seq);
  const choice = right ? good : (good + 1) % 4;
  const r = await c.req('POST', `${BASE}/runs/${run.runId}/answer`, { secret: run.secret, seq: run.q.seq, questionId: run.q.id, choice });
  expect(r.statusCode).toBe(200);
  const b = r.json() as TriviaAnswerResponse;
  if (b.next) run.q = b.next;
  return { b, choice };
}
/** Restores the seed bank (some tests narrow it) and refreshes the server's cache through the admin API. */
async function restoreBank(admin: Client) {
  await env.db.update(triviaQuestions).set({ active: true }).where(sql`id not like 'adm-%'`);
  expect((await admin.req('PATCH', '/api/admin/trivia/questions/gas-001', { active: true })).statusCode).toBe(200);
}

describe('¿Qué tan dominicano eres? — server-authoritative trivia', () => {
  it('is in the catalog with guest play and seeds the verified question bank', async () => {
    const games = (await new Client(env.app).req('GET', '/api/platform/games')).json().games as { id: string; playable: boolean; guestPlay: boolean }[];
    expect(games.find((g) => g.id === 'que-tan-dominicano')).toMatchObject({ playable: true });
    const [n] = await env.db.select({ n: sql<number>`count(*)::int` }).from(triviaQuestions).where(sql`id not like 'adm-%'`);
    expect(n.n).toBeGreaterThanOrEqual(200);
  });

  it('serves questions without their answer and scores a guest run until the first mistake', async () => {
    const g = await new Client(env.app).init();
    const r = await g.req('POST', `${BASE}/runs`);
    expect(r.statusCode).toBe(201);
    const raw = r.body;
    const start = r.json() as TriviaStartResponse;
    expect(Object.keys(start.question).sort()).toEqual(['category', 'difficulty', 'id', 'options', 'question', 'seq']);
    expect(start.question.options).toHaveLength(4);
    expect(raw).not.toMatch(/answer|explanation|source/i);
    const [q] = await env.db.select().from(triviaQuestions).where(eq(triviaQuestions.id, start.question.id));
    expect([...start.question.options].sort()).toEqual([...q.options].sort());

    const run: Run = { runId: start.runId, secret: start.secret, q: start.question };
    const pts = { facil: 100, intermedio: 200, experto: 350 } as const;
    let expected = 0;
    for (let i = 1; i <= 3; i++) {
      const d = run.q.difficulty;
      const { b } = await answer(g, run, true);
      expected += pts[d] + (i === 3 ? 50 : 0);
      expect(b.correct).toBe(true);
      expect(b.state).toMatchObject({ correct: i, streak: i, bestStreak: i, score: expected });
      expect(b.bonus).toBe(i === 3 ? 50 : 0);
      expect(b.next?.seq).toBe(i + 1);
      expect(b.result).toBeNull();
    }
    const lastQ = run.q;
    const { b: wrong, choice } = await answer(g, run, false);
    expect(wrong.correct).toBe(false);
    expect(wrong.correctIndex).not.toBe(choice);
    expect(wrong.explanation.length).toBeGreaterThan(8);
    expect(wrong.sourceUrl).toMatch(/^https:\/\//);
    expect(wrong.next).toBeNull();
    expect(wrong.state).toMatchObject({ score: expected, correct: 3, streak: 0, bestStreak: 3 });
    expect(wrong.result).toMatchObject({ reason: 'wrong', score: expected, correct: 3, bestStreak: 3, classification: 'Dominicano en práctica', needsName: true, previousBest: null });

    // the run is over: no more answers
    const again = await g.req('POST', `${BASE}/runs/${run.runId}/answer`, { secret: run.secret, seq: lastQ.seq + 1, questionId: lastQ.id, choice: 0 });
    expect(again.statusCode).toBe(409);
    const [row] = await env.db.select().from(arcadeRuns).where(eq(arcadeRuns.id, run.runId));
    expect(row).toMatchObject({ status: 'verified', score: expected });
    expect(row.stats).toMatchObject({ correct: 3, bestStreak: 3, asked: 4 });
  });

  it('ignores double submissions and rejects stale, invalid or foreign answers', async () => {
    const g = await new Client(env.app).init();
    const run = await start(g);
    const choice = await rightChoice(run.runId, 1);
    const body = { secret: run.secret, seq: 1, questionId: run.q.id, choice };
    const [a, b] = await Promise.all([g.req('POST', `${BASE}/runs/${run.runId}/answer`, body), g.req('POST', `${BASE}/runs/${run.runId}/answer`, body)]);
    expect(a.statusCode).toBe(200);
    expect(b.statusCode).toBe(200);
    expect(a.json().state).toEqual(b.json().state);
    expect(a.json().state.correct).toBe(1);
    // a different choice for an answered question
    expect((await g.req('POST', `${BASE}/runs/${run.runId}/answer`, { ...body, choice: (choice + 1) % 4 })).json().error).toBe('already_answered');
    // a question that is not the current one / not in the run
    expect((await g.req('POST', `${BASE}/runs/${run.runId}/answer`, { ...body, seq: 5 })).statusCode).toBe(409);
    expect((await g.req('POST', `${BASE}/runs/${run.runId}/answer`, { ...body, seq: 2, questionId: 'gas-001' })).json().error).toBe('stale_question');
    // invalid payloads, unknown ids, wrong secret
    expect((await g.req('POST', `${BASE}/runs/${run.runId}/answer`, { ...body, choice: 4 })).statusCode).toBe(400);
    expect((await g.req('POST', `${BASE}/runs/not-a-uuid/answer`, body)).statusCode).toBe(404);
    expect((await g.req('POST', `${BASE}/runs/00000000-0000-4000-8000-000000000000/answer`, body)).statusCode).toBe(404);
    expect((await g.req('POST', `${BASE}/runs/${run.runId}/answer`, { ...body, secret: 'x'.repeat(48) })).statusCode).toBe(404);
    // somebody else's account run
    const owner = await newUser('trivia_owner');
    const mine = await start(owner);
    const thief = await newUser('trivia_thief');
    const r = await thief.req('POST', `${BASE}/runs/${mine.runId}/answer`, { secret: mine.secret, seq: 1, questionId: mine.q.id, choice: 0 });
    expect(r.statusCode).toBe(403);
  });

  it('resumes after a reload with the same question and the same option order', async () => {
    const g = await new Client(env.app).init();
    const run = await start(g);
    await answer(g, run, true);
    const r = await g.req('POST', `${BASE}/runs/${run.runId}/resume`, { secret: run.secret });
    expect(r.statusCode).toBe(200);
    expect(r.json().question).toEqual(run.q);
    expect(r.json().state.correct).toBe(1);
    expect(r.json().result).toBeNull();
    // the reloaded page keeps playing
    const { b } = await answer(g, run, false);
    expect(b.result?.reason).toBe('wrong');
    const done = await g.req('POST', `${BASE}/runs/${run.runId}/resume`, { secret: run.secret });
    expect(done.json().question).toBeNull();
    expect(done.json().result).toMatchObject({ reason: 'wrong', correct: 1 });
  });

  it('never repeats a question in a run and labels every difficulty', async () => {
    const g = await new Client(env.app).init();
    const run = await start(g);
    const seen = new Set<string>([run.q.id]);
    const difficulties = new Set<string>([run.q.difficulty]);
    for (let i = 0; i < 60; i++) {
      const { b } = await answer(g, run, true);
      if (!b.next) break;
      expect(seen.has(b.next.id)).toBe(false);
      seen.add(b.next.id);
      difficulties.add(b.next.difficulty);
    }
    expect(seen.size).toBe(61);
    expect([...difficulties].sort()).toEqual(['experto', 'facil', 'intermedio']);
    // every streak bonus up to 30 was paid exactly once: 50 + 100 + 250 + 500 + 1000
    const [row] = await env.db.select({ state: arcadeRuns.state }).from(arcadeRuns).where(eq(arcadeRuns.id, run.runId));
    const asked = (row.state as { asked: { bonus?: number }[] }).asked;
    expect(asked.reduce((s, a) => s + (a.bonus ?? 0), 0)).toBe(1900);
  });

  it('ends gracefully and saves the run when the bank runs out; refuses to start with no questions', async () => {
    const admin = await makeAdmin('trivia_bank_admin');
    const keep = ['gas-001', 'his-001', 'mus-001'];
    try {
      await env.db.update(triviaQuestions).set({ active: false }).where(notInArray(triviaQuestions.id, keep));
      expect((await admin.req('PATCH', '/api/admin/trivia/questions/gas-001', { active: true })).statusCode).toBe(200);
      const g = await new Client(env.app).init();
      const run = await start(g);
      let last: TriviaAnswerResponse | null = null;
      for (let i = 0; i < 3; i++) last = (await answer(g, run, true)).b;
      expect(last?.next).toBeNull();
      expect(last?.result).toMatchObject({ reason: 'exhausted', correct: 3 });
      const [row] = await env.db.select({ status: arcadeRuns.status }).from(arcadeRuns).where(eq(arcadeRuns.id, run.runId));
      expect(row.status).toBe('verified');

      await env.db.update(triviaQuestions).set({ active: false }).where(inArray(triviaQuestions.id, keep.slice(1)));
      expect((await admin.req('PATCH', '/api/admin/trivia/questions/gas-001', { active: false })).statusCode).toBe(200);
      const none = await g.req('POST', `${BASE}/runs`);
      expect(none.statusCode).toBe(503);
      expect(none.json().error).toBe('no_questions');
    } finally {
      await restoreBank(admin);
    }
  });

  it('avoids the questions of the previous runs while fresh ones remain', async () => {
    const admin = await makeAdmin('trivia_recent_admin');
    const keep = ['gas-001', 'gas-002', 'his-001', 'his-002', 'mus-001', 'mus-002'];
    try {
      await env.db.update(triviaQuestions).set({ active: false }).where(notInArray(triviaQuestions.id, keep));
      expect((await admin.req('PATCH', '/api/admin/trivia/questions/gas-001', { active: true })).statusCode).toBe(200);
      const p = await newUser('trivia_recent_player');
      const first = await start(p);
      const a = [first.q.id];
      for (let i = 0; i < 2; i++) a.push((await answer(p, first, true)).b.next!.id);
      await p.req('POST', `${BASE}/runs/${first.runId}/end`, { secret: first.secret });
      const second = await start(p);
      const b = [second.q.id];
      for (let i = 0; i < 2; i++) b.push((await answer(p, second, true)).b.next!.id);
      // the previous run asked a[0..1] (the third was dropped when leaving): the next run starts with the others
      const playedBefore = new Set(a.slice(0, 2));
      expect(b.filter((id) => playedBefore.has(id))).toEqual([]);
    } finally {
      await restoreBank(admin);
    }
  });

  it('keeps personal bests, records, achievements and rankings for accounts', async () => {
    const p = await newUser('trivia_player');
    // run 1: 2 correct then a mistake
    const r1 = await start(p);
    await answer(p, r1, true);
    await answer(p, r1, true);
    const res1 = (await answer(p, r1, false)).b.result as TriviaResult;
    expect(res1.previousBest).toBeNull();
    expect(res1.newRecord).toBe(true);
    expect(res1.unlocked.map((u) => u.id)).toContain('qtd_primer_intento');
    expect(res1.rank).toBeGreaterThanOrEqual(1);
    expect(res1.dayRank).toBeGreaterThanOrEqual(1);
    expect(res1.needsName).toBe(false);
    // run 2: better
    const r2 = await start(p);
    for (let i = 0; i < 6; i++) await answer(p, r2, true);
    const res2 = (await answer(p, r2, false)).b.result as TriviaResult;
    expect(res2.previousBest).toBe(res1.score);
    expect(res2.newRecord).toBe(true);
    expect(res2.classification).toBe('Dominicano de corazón');
    expect(res2.unlocked.map((u) => u.id).sort()).toEqual(['qtd_calentando_motores', 'qtd_el_que_mas_sabe']);
    // run 3: worse — no record, no repeated unlocks
    const r3 = await start(p);
    const res3 = (await answer(p, r3, false)).b.result as TriviaResult;
    expect(res3.newRecord).toBe(false);
    expect(res3.unlocked).toEqual([]);

    const dash = (await p.req('GET', '/api/platform/dashboard')).json();
    const ids = (dash.achievements.list as { id: string; unlockedAt: string | null }[]).filter((a) => a.unlockedAt).map((a) => a.id);
    expect(ids).toEqual(expect.arrayContaining(['qtd_primer_intento', 'qtd_calentando_motores', 'qtd_el_que_mas_sabe']));
    const me = (await p.req('GET', `${BASE}/me`)).json();
    expect(me).toMatchObject({ runs: 3, bestScore: res2.score, bestCorrect: 6, bestStreak: 6, totalCorrect: 8 });
    const board = (await p.req('GET', `${BASE}/leaderboard?period=week`)).json();
    expect(board.me).toMatchObject({ best: res2.score, correct: 6 });
    expect(board.entries.some((e: { name: string }) => e.name === 'trivia_player')).toBe(true);
    expect((await new Client(env.app).req('GET', `${BASE}/me`)).statusCode).toBe(401);
  });

  it('orders the tables by score, then correct answers, then best streak, then earliest', async () => {
    const now = Date.now();
    const mk = (name: string, score: number, correct: number, bestStreak: number, minsAgo: number) => ({
      gameId: 'que-tan-dominicano',
      guestName: name,
      seed: 1,
      simVersion: 1,
      secretHash: 'x'.repeat(64),
      status: 'verified',
      score,
      stats: { correct, bestStreak, asked: correct + 1 },
      finishedAt: new Date(now - minsAgo * 60_000),
      state: { v: 1, asked: [] },
    });
    // scores far above any real test run so these rows are the top of the table
    await env.db.insert(arcadeRuns).values([mk('OrdenD', 900_000, 9, 9, 1), mk('OrdenA', 900_000, 10, 10, 2), mk('OrdenB', 900_000, 10, 9, 3), mk('OrdenC', 900_000, 10, 9, 1), mk('OrdenE', 950_000, 1, 1, 1)]);
    try {
      const entries = (await new Client(env.app).req('GET', `${BASE}/leaderboard?period=all&limit=5`)).json().entries as { name: string; rank: number }[];
      expect(entries.map((e) => e.name)).toEqual(['OrdenE', 'OrdenA', 'OrdenB', 'OrdenC', 'OrdenD']);
      expect(entries.map((e) => e.rank)).toEqual([1, 2, 3, 4, 5]);
    } finally {
      await env.db.delete(arcadeRuns).where(sql`guest_name like 'Orden%'`);
    }
  });

  it('lets guests pick a clean nickname once, after a run with points', async () => {
    const zero = await new Client(env.app).init();
    const z = await start(zero);
    const lost = (await answer(zero, z, false)).b.result as TriviaResult;
    expect(lost).toMatchObject({ score: 0, needsName: false });
    expect((await zero.req('POST', `${BASE}/runs/${z.runId}/name`, { secret: z.secret, guestName: 'SinPuntos' })).json().error).toBe('nothing_to_save');

    const g = await new Client(env.app).init();
    const run = await start(g);
    // not before the run ends
    expect((await g.req('POST', `${BASE}/runs/${run.runId}/name`, { secret: run.secret, guestName: 'Quisqueyano' })).json().error).toBe('run_not_over');
    await answer(g, run, true);
    await answer(g, run, false);
    expect((await g.req('POST', `${BASE}/runs/${run.runId}/name`, { secret: run.secret, guestName: 'mamaguevo' })).json().error).toBe('guest_name_invalid');
    expect((await g.req('POST', `${BASE}/runs/${run.runId}/name`, { secret: run.secret, guestName: 'trivia_player' })).json().error).toBe('guest_name_taken');
    const ok = await g.req('POST', `${BASE}/runs/${run.runId}/name`, { secret: run.secret, guestName: 'Quisqueyano' });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().result).toMatchObject({ needsName: false, newRecord: true });
    expect(ok.json().result.rank).toBeGreaterThanOrEqual(1);
    expect((await g.req('POST', `${BASE}/runs/${run.runId}/name`, { secret: run.secret, guestName: 'OtroNombre' })).json().error).toBe('name_already_set');
    const board = (await g.req('GET', `${BASE}/leaderboard?period=day&limit=100`)).json();
    expect(board.entries.some((e: { name: string; guest: boolean }) => e.name === 'Quisqueyano' && e.guest)).toBe(true);
  });

  it('lets the player leave: the run counts with the points earned so far', async () => {
    const g = await new Client(env.app).init();
    const run = await start(g);
    const { b } = await answer(g, run, true);
    const r = await g.req('POST', `${BASE}/runs/${run.runId}/end`, { secret: run.secret });
    expect(r.statusCode).toBe(200);
    expect(r.json().result).toMatchObject({ reason: 'forfeit', score: b.state.score, correct: 1 });
    // leaving twice is harmless; answering after leaving is refused
    expect((await g.req('POST', `${BASE}/runs/${run.runId}/end`, { secret: run.secret })).json().result.score).toBe(b.state.score);
    expect((await g.req('POST', `${BASE}/runs/${run.runId}/answer`, { secret: run.secret, seq: 2, questionId: run.q.id, choice: 0 })).statusCode).toBe(409);
  });

  it('manages the question bank and the tables from Admin — authorized on the server', async () => {
    const admin = await makeAdmin('trivia_admin');
    const user = await newUser('trivia_user');
    const input = { category: 'historia', difficulty: 'facil', question: '¿Pregunta creada en el panel?', options: ['Uno', 'Dos', 'Tres', 'Cuatro'], answerIndex: 1, explanation: 'Explicación de la pregunta.', sourceUrl: 'https://es.wikipedia.org/wiki/Rep%C3%BAblica_Dominicana', sourceTitle: 'Wikipedia' };
    expect((await user.req('GET', '/api/admin/trivia/questions')).statusCode).toBe(403);
    expect((await user.req('POST', '/api/admin/trivia/questions', input)).statusCode).toBe(403);
    expect((await new Client(env.app).init().then((c) => c.req('GET', '/api/admin/trivia/questions'))).statusCode).toBe(401);
    expect((await admin.req('POST', '/api/admin/trivia/questions', { ...input, sourceUrl: 'http://inseguro.example' })).statusCode).toBe(400);
    expect((await admin.req('POST', '/api/admin/trivia/questions', { ...input, options: ['A', 'A', 'B', 'C'] })).statusCode).toBe(400);
    const created = await admin.req('POST', '/api/admin/trivia/questions', input);
    expect(created.statusCode).toBe(201);
    const id = created.json().question.id as string;
    expect(id).toMatch(/^adm-/);
    const off = await admin.req('PATCH', `/api/admin/trivia/questions/${id}`, { active: false, answerIndex: 3 });
    expect(off.json().question).toMatchObject({ active: false, answerIndex: 3, question: input.question });
    expect((await admin.req('PATCH', `/api/admin/trivia/questions/${id}`, { answerIndex: 9 })).statusCode).toBe(400);
    expect((await admin.req('PATCH', '/api/admin/trivia/questions/no-existe', { active: true })).statusCode).toBe(404);
    const list = (await admin.req('GET', '/api/admin/trivia/questions')).json().questions as { id: string }[];
    expect(list.length).toBeGreaterThanOrEqual(201);
    // moderation: hide a guest entry from the tables
    const runs = (await admin.req('GET', '/api/admin/trivia/runs')).json().runs as { id: string; name: string }[];
    const target = runs.find((r) => r.name === 'Quisqueyano')!;
    expect((await user.req('PATCH', `/api/admin/trivia/runs/${target.id}`, { hidden: true })).statusCode).toBe(403);
    expect((await admin.req('PATCH', `/api/admin/trivia/runs/${target.id}`, { hidden: true })).statusCode).toBe(200);
    const board = (await admin.req('GET', `${BASE}/leaderboard?period=all&limit=100`)).json();
    expect(board.entries.some((e: { name: string }) => e.name === 'Quisqueyano')).toBe(false);
  });
});
