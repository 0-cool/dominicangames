import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  TRIVIA_CATEGORIES,
  TRIVIA_CONFIG,
  triviaAnswerPoints,
  triviaClassification,
  triviaPickDifficulty,
  triviaQuestionInputSchema,
  triviaSelectQuestion,
  triviaShuffle,
  triviaStreakBonus,
  type TriviaPoolItem,
} from '../src/index.ts';

/** Small deterministic PRNG (mulberry32) so the statistical tests are reproducible. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pool: TriviaPoolItem[] = [];
for (const category of TRIVIA_CATEGORIES)
  for (const difficulty of ['facil', 'intermedio', 'experto'] as const)
    for (let i = 0; i < 20; i++) pool.push({ id: `${category}-${difficulty}-${i}`, category, difficulty });

describe('¿Qué tan dominicano eres? — rules', () => {
  it('distributes difficulties close to 35 / 40 / 25 %', () => {
    const r = rng(42);
    const n = 30_000;
    const count = { facil: 0, intermedio: 0, experto: 0 };
    for (let i = 0; i < n; i++) count[triviaPickDifficulty(['facil', 'intermedio', 'experto'], r())!]++;
    expect(count.facil / n).toBeCloseTo(0.35, 1);
    expect(count.intermedio / n).toBeCloseTo(0.4, 1);
    expect(count.experto / n).toBeCloseTo(0.25, 1);
    expect(Math.abs(count.facil / n - 0.35)).toBeLessThan(0.015);
    expect(Math.abs(count.experto / n - 0.25)).toBeLessThan(0.015);
  });

  it('renormalises the weights when a difficulty has no questions left', () => {
    expect(triviaPickDifficulty(['experto'], 0)).toBe('experto');
    expect(triviaPickDifficulty(['experto'], 0.99)).toBe('experto');
    expect(triviaPickDifficulty([], 0.5)).toBeNull();
    // only fácil + intermedio: 35 / 75 of the range is fácil
    expect(triviaPickDifficulty(['facil', 'intermedio'], 0.46)).toBe('facil');
    expect(triviaPickDifficulty(['facil', 'intermedio'], 0.47)).toBe('intermedio');
  });

  it('never repeats a question within a run and ends when the pool is exhausted', () => {
    const r = rng(7);
    const used = new Set<string>();
    let last = null;
    for (let i = 0; i < pool.length; i++) {
      const q = triviaSelectQuestion(pool, used, new Set(), r, last);
      expect(q).not.toBeNull();
      expect(used.has(q!.id)).toBe(false);
      used.add(q!.id);
      last = q!.category;
    }
    expect(used.size).toBe(pool.length);
    expect(triviaSelectQuestion(pool, used, new Set(), r)).toBeNull();
    expect(triviaSelectQuestion([], new Set(), new Set(), r)).toBeNull();
  });

  it('avoids questions of recent runs while fresh ones remain, then reuses them', () => {
    const small = pool.slice(0, 6);
    const recent = new Set(small.slice(0, 4).map((q) => q.id));
    const r = rng(3);
    const used = new Set<string>();
    const first = [triviaSelectQuestion(small, used, recent, r)!, triviaSelectQuestion(small, new Set([small[4].id]), recent, r)!];
    expect(recent.has(first[0].id)).toBe(false);
    expect(first[1].id).toBe(small[5].id);
    // everything fresh used: recent questions come back
    const q = triviaSelectQuestion(small, new Set([small[4].id, small[5].id]), recent, r);
    expect(q && recent.has(q.id)).toBe(true);
  });

  it('avoids repeating the previous category when possible', () => {
    const r = rng(11);
    for (let i = 0; i < 200; i++) expect(triviaSelectQuestion(pool, new Set(), new Set(), r, 'historia')!.category).not.toBe('historia');
    const onlyHistory = pool.filter((q) => q.category === 'historia');
    expect(triviaSelectQuestion(onlyHistory, new Set(), new Set(), r, 'historia')!.category).toBe('historia');
  });

  it('shuffles options into a real permutation with every position possible', () => {
    const r = rng(5);
    const seen = new Set<string>();
    const firstPos = [0, 0, 0, 0];
    for (let i = 0; i < 4000; i++) {
      const p = triviaShuffle(4, r);
      expect([...p].sort()).toEqual([0, 1, 2, 3]);
      seen.add(p.join(''));
      firstPos[p.indexOf(0)]++;
    }
    expect(seen.size).toBe(24);
    for (const c of firstPos) expect(c / 4000).toBeGreaterThan(0.2);
  });

  it('scores by difficulty and pays each streak bonus once', () => {
    expect(triviaAnswerPoints('facil', 1)).toEqual({ base: 100, bonus: 0 });
    expect(triviaAnswerPoints('intermedio', 3)).toEqual({ base: 200, bonus: 50 });
    expect(triviaAnswerPoints('experto', 5)).toEqual({ base: 350, bonus: 100 });
    expect([3, 5, 10, 20, 30].map(triviaStreakBonus)).toEqual([50, 100, 250, 500, 1000]);
    expect([1, 2, 4, 6, 11, 31, 60].map(triviaStreakBonus)).toEqual([0, 0, 0, 0, 0, 0, 0]);
    // a perfect 30-question run collects every bonus exactly once
    let bonus = 0;
    for (let s = 1; s <= 40; s++) bonus += triviaStreakBonus(s);
    expect(bonus).toBe(1900);
  });

  it('classifies runs by correct answers', () => {
    const t = [0, 2, 3, 5, 6, 10, 11, 20, 21, 30, 31, 50, 51, 120].map(triviaClassification);
    expect(t).toEqual([
      'Turista perdido', 'Turista perdido', 'Dominicano en práctica', 'Dominicano en práctica', 'Dominicano de corazón', 'Dominicano de corazón',
      'Dominicano auténtico', 'Dominicano auténtico', 'Dominicano de pura cepa', 'Dominicano de pura cepa', 'Leyenda dominicana', 'Leyenda dominicana',
      'Patrimonio nacional', 'Patrimonio nacional',
    ]);
  });

  it('validates questions: four distinct options, a valid answer and an https source', () => {
    const ok = { category: 'historia', difficulty: 'facil', question: '¿Pregunta de prueba?', options: ['A', 'B', 'C', 'D'], answerIndex: 2, explanation: 'Explicación de prueba.', sourceUrl: 'https://example.org/x', sourceTitle: 'Fuente' };
    expect(triviaQuestionInputSchema.safeParse(ok).success).toBe(true);
    expect(triviaQuestionInputSchema.safeParse({ ...ok, options: ['A', 'B', 'C'] }).success).toBe(false);
    expect(triviaQuestionInputSchema.safeParse({ ...ok, options: ['A', 'a', 'C', 'D'] }).success).toBe(false);
    expect(triviaQuestionInputSchema.safeParse({ ...ok, answerIndex: 4 }).success).toBe(false);
    expect(triviaQuestionInputSchema.safeParse({ ...ok, sourceUrl: 'http://example.org' }).success).toBe(false);
    expect(triviaQuestionInputSchema.safeParse({ ...ok, sourceUrl: 'javascript:alert(1)' }).success).toBe(false);
    expect(triviaQuestionInputSchema.safeParse({ ...ok, category: 'politica' }).success).toBe(false);
  });

  it('the bundled question bank is valid, sourced and large enough', () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const bank = JSON.parse(readFileSync(resolve(here, '../../../apps/server/src/games/que-tan-dominicano/questions.json'), 'utf8')) as { id: string; question: string }[];
    const ids = new Set<string>();
    const texts = new Set<string>();
    const perCategory = new Map<string, number>();
    for (const q of bank) {
      const parsed = triviaQuestionInputSchema.safeParse(q);
      expect(parsed.success, `${q.id}: ${parsed.error?.message}`).toBe(true);
      expect(ids.has(q.id)).toBe(false);
      expect(texts.has(q.question)).toBe(false);
      ids.add(q.id);
      texts.add(q.question);
      perCategory.set(parsed.data!.category, (perCategory.get(parsed.data!.category) ?? 0) + 1);
    }
    expect(bank.length).toBeGreaterThanOrEqual(200);
    for (const c of TRIVIA_CATEGORIES) expect(perCategory.get(c) ?? 0).toBeGreaterThanOrEqual(25);
    expect(Object.values(TRIVIA_CONFIG.weights).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
  });
});
