import { z } from 'zod';

/**
 * ¿Qué tan dominicano eres? — survival trivia. Contract shared by the server (authoritative scoring) and the web
 * client: categories, difficulty weights, points, streak bonuses, classifications and the pure selection helpers.
 * See docs/QUE_TAN_DOMINICANO.md.
 */
export const TRIVIA_GAME_ID = 'que-tan-dominicano';

export const TRIVIA_CATEGORIES = ['gastronomia', 'expresiones', 'musica', 'deportes', 'geografia', 'tradiciones', 'vida_cotidiana', 'historia', 'farandula'] as const;
export type TriviaCategory = (typeof TRIVIA_CATEGORIES)[number];

export const TRIVIA_CATEGORY_LABELS: Record<TriviaCategory, string> = {
  gastronomia: 'Gastronomía',
  expresiones: 'Expresiones dominicanas',
  musica: 'Música',
  deportes: 'Deportes',
  geografia: 'Geografía',
  tradiciones: 'Tradiciones',
  vida_cotidiana: 'Vida cotidiana',
  historia: 'Historia',
  farandula: 'Farándula',
};

export const TRIVIA_DIFFICULTIES = ['facil', 'intermedio', 'experto'] as const;
export type TriviaDifficulty = (typeof TRIVIA_DIFFICULTIES)[number];

export const TRIVIA_DIFFICULTY_LABELS: Record<TriviaDifficulty, string> = { facil: 'Fácil', intermedio: 'Intermedio', experto: 'Experto' };

/** Game rules. Change the weights or points here: server and client read the same values. */
export const TRIVIA_CONFIG = {
  /** Chance of each difficulty for the next question (renormalised over the difficulties that still have questions). */
  weights: { facil: 0.35, intermedio: 0.4, experto: 0.25 } as Record<TriviaDifficulty, number>,
  points: { facil: 100, intermedio: 200, experto: 350 } as Record<TriviaDifficulty, number>,
  /** One-time bonus when the run's streak reaches each mark. */
  streakBonuses: [
    { streak: 3, bonus: 50 },
    { streak: 5, bonus: 100 },
    { streak: 10, bonus: 250 },
    { streak: 20, bonus: 500 },
    { streak: 30, bonus: 1000 },
  ],
  /** Questions of the player's most recent finished runs are only reused when nothing else is left. */
  recentRuns: 2,
} as const;

/** Titles by number of correct answers in a run (inclusive lower bounds). */
export const TRIVIA_CLASSIFICATIONS = [
  { min: 0, title: 'Turista perdido' },
  { min: 3, title: 'Dominicano en práctica' },
  { min: 6, title: 'Dominicano de corazón' },
  { min: 11, title: 'Dominicano auténtico' },
  { min: 21, title: 'Dominicano de pura cepa' },
  { min: 31, title: 'Leyenda dominicana' },
  { min: 51, title: 'Patrimonio nacional' },
] as const;

export function triviaClassification(correct: number): string {
  let title: string = TRIVIA_CLASSIFICATIONS[0].title;
  for (const c of TRIVIA_CLASSIFICATIONS) if (correct >= c.min) title = c.title;
  return title;
}

/** Bonus earned when the streak becomes `streak` (0 when it is not a milestone). Each mark is reached once per run. */
export function triviaStreakBonus(streak: number): number {
  return TRIVIA_CONFIG.streakBonuses.find((b) => b.streak === streak)?.bonus ?? 0;
}

/** Points for a correct answer that takes the streak to `streak`. */
export function triviaAnswerPoints(difficulty: TriviaDifficulty, streak: number): { base: number; bonus: number } {
  return { base: TRIVIA_CONFIG.points[difficulty], bonus: triviaStreakBonus(streak) };
}

export interface TriviaPoolItem {
  id: string;
  difficulty: TriviaDifficulty;
  category: TriviaCategory;
}

/** Picks a difficulty with the configured weights among those that are available. `r` ∈ [0, 1). */
export function triviaPickDifficulty(available: readonly TriviaDifficulty[], r: number, weights = TRIVIA_CONFIG.weights): TriviaDifficulty | null {
  const list = TRIVIA_DIFFICULTIES.filter((d) => available.includes(d) && weights[d] > 0);
  if (!list.length) return null;
  const total = list.reduce((s, d) => s + weights[d], 0);
  let x = Math.min(Math.max(r, 0), 0.999_999_999) * total;
  for (const d of list) {
    x -= weights[d];
    if (x < 0) return d;
  }
  return list[list.length - 1];
}

/**
 * Chooses the next question. Never repeats a question of the run (`used`); questions of recent runs (`recent`) are
 * only taken when no fresh question is left; the previous category is avoided when possible.
 * `rand` returns numbers in [0, 1). Returns null when the pool is exhausted.
 */
export function triviaSelectQuestion(
  pool: readonly TriviaPoolItem[],
  used: ReadonlySet<string>,
  recent: ReadonlySet<string>,
  rand: () => number,
  lastCategory: TriviaCategory | null = null,
  weights = TRIVIA_CONFIG.weights,
): TriviaPoolItem | null {
  const unused = pool.filter((q) => !used.has(q.id));
  if (!unused.length) return null;
  const fresh = unused.filter((q) => !recent.has(q.id));
  const candidates = fresh.length ? fresh : unused;
  const difficulty = triviaPickDifficulty([...new Set(candidates.map((q) => q.difficulty))], rand(), weights);
  let list = candidates.filter((q) => q.difficulty === difficulty);
  if (!list.length) list = candidates; // every available difficulty has weight 0
  const otherCategory = list.filter((q) => q.category !== lastCategory);
  if (otherCategory.length) list = otherCategory;
  return list[Math.floor(rand() * list.length) % list.length];
}

/** Fisher–Yates permutation of 0..n-1 (`order[i]` = original option shown at position i). */
export function triviaShuffle(n: number, rand: () => number): number[] {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1)) % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ───────────── Question bank (administration and seed validation) ─────────────

const text = (min: number, max: number) => z.string().trim().min(min).max(max);

export const triviaQuestionInputSchema = z
  .object({
    category: z.enum(TRIVIA_CATEGORIES),
    difficulty: z.enum(TRIVIA_DIFFICULTIES),
    question: text(8, 300),
    options: z.array(text(1, 140)).length(4),
    /** Index of the correct option in `options`. */
    answerIndex: z.number().int().min(0).max(3),
    explanation: text(8, 600),
    sourceUrl: z.url({ protocol: /^https$/ }).max(500),
    sourceTitle: text(3, 200),
    active: z.boolean().default(true),
  })
  .refine((q) => new Set(q.options.map((o) => o.toLocaleLowerCase('es'))).size === 4, { message: 'Las cuatro opciones deben ser distintas.', path: ['options'] });
export type TriviaQuestionInput = z.infer<typeof triviaQuestionInputSchema>;

export interface TriviaQuestionAdmin extends TriviaQuestionInput {
  id: string;
  createdAt: string;
  updatedAt: string;
}

// ───────────── API contract ─────────────

/** A question as the player sees it: options already shuffled, the answer is never included. */
export interface TriviaQuestionView {
  /** 1-based number of the question in the run. */
  seq: number;
  id: string;
  category: TriviaCategory;
  difficulty: TriviaDifficulty;
  question: string;
  options: string[];
}

export interface TriviaRunState {
  score: number;
  correct: number;
  streak: number;
  bestStreak: number;
  lastPoints: number;
}

export interface TriviaCategoryResult {
  category: TriviaCategory;
  asked: number;
  correct: number;
}

export type TriviaEndReason = 'wrong' | 'exhausted' | 'forfeit';

export interface TriviaResult {
  reason: TriviaEndReason;
  score: number;
  correct: number;
  bestStreak: number;
  highestDifficulty: TriviaDifficulty | null;
  categories: TriviaCategoryResult[];
  classification: string;
  /** Best score before this run (null on the first run, and for guests without a nickname). */
  previousBest: number | null;
  newRecord: boolean;
  rank: number | null;
  weekRank: number | null;
  dayRank: number | null;
  unlocked: { id: string; title: string; points: number }[];
  /** Guests: pick a nickname to appear in the rankings. */
  needsName: boolean;
}

export interface TriviaStartResponse {
  runId: string;
  secret: string;
  state: TriviaRunState;
  question: TriviaQuestionView;
}

export interface TriviaAnswerResponse {
  correct: boolean;
  /** Position (in the shuffled options) of the right answer. */
  correctIndex: number;
  explanation: string;
  sourceUrl: string;
  sourceTitle: string;
  points: number;
  bonus: number;
  state: TriviaRunState;
  next: TriviaQuestionView | null;
  result: TriviaResult | null;
}

export interface TriviaResumeResponse {
  runId: string;
  state: TriviaRunState;
  question: TriviaQuestionView | null;
  result: TriviaResult | null;
}

export const triviaSecretSchema = z.object({ secret: z.string().min(16).max(64) });
export const triviaAnswerSchema = triviaSecretSchema.extend({
  seq: z.number().int().min(1).max(10_000),
  questionId: z.string().min(1).max(40),
  choice: z.number().int().min(0).max(3),
});

export interface TriviaLeaderboardEntry {
  rank: number;
  name: string;
  avatar: string | null;
  guest: boolean;
  score: number;
  correct: number;
  bestStreak: number;
  at: string;
}

export type TriviaPeriod = 'all' | 'week' | 'day';

export interface TriviaLeaderboard {
  period: TriviaPeriod;
  entries: TriviaLeaderboardEntry[];
  me: { best: number; correct: number; rank: number | null } | null;
}

export interface TriviaMe {
  runs: number;
  bestScore: number | null;
  bestCorrect: number;
  bestStreak: number;
  totalCorrect: number;
  categories: TriviaCategoryResult[];
  rank: number | null;
}
