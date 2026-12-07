import { z } from 'zod';

/**
 * Moto RD — API contract between the web client and the server. The physics, levels and garage catalogue live in
 * @sd/moto (shared by the browser and the server replay).
 */
export const MOTO_GAME_ID = 'moto-rd';

const count = (max: number) => z.number().int().min(0).max(max);

export const motoRunStatsSchema = z.object({
  finished: z.boolean(),
  crashed: z.boolean(),
  ticks: count(300 * 120),
  trickPoints: count(10_000_000),
  tricks: count(100_000),
  flips: count(100_000),
  bestJumpFlips: count(1000),
  longestWheelieMs: count(300_000),
  longestAirMs: count(300_000),
  coins: count(10_000),
});
export type MotoRunStats = z.infer<typeof motoRunStatsSchema>;

export const motoStartSchema = z.object({ levelId: z.string().min(1).max(32) });

export const motoFinishSchema = z.object({
  secret: z.string().min(20).max(100),
  ticks: z.number().int().min(1).max(300 * 120),
  stats: motoRunStatsSchema,
  /** Input changes (see @sd/moto encodeInputs). */
  inputs: z.array(z.number().int().min(0)).max(60_000),
  simVersion: z.number().int(),
});
export type MotoFinishInput = z.infer<typeof motoFinishSchema>;

export interface MotoBikeConfig {
  bike: string;
  upgrades: Record<string, number>;
}

export interface MotoTicket {
  runId: string;
  secret: string;
  levelId: string;
  /** The bike the run must be played with (the server replays it with exactly this). */
  config: MotoBikeConfig;
  simVersion: number;
}

export interface MotoFinishResult {
  status: 'verified' | 'rejected';
  reasons?: string[];
  finished: boolean;
  timeMs: number | null;
  stars: number;
  /** Best stars on this level after the run, and whether this run improved them. */
  bestStars: number;
  newStars: boolean;
  bestMs: number | null;
  /** Best time on this level before the run (null if none). */
  previousBestMs: number | null;
  newRecord: boolean;
  coinsEarned: number;
  /** Garage balance after the run (accounts only). */
  coins: number | null;
  rank: number | null;
  weekRank: number | null;
  dayRank: number | null;
  unlocked: { id: string; title: string; points: number }[];
  /** Guests with a finished run: pick a nickname to appear in the level ranking. */
  needsName: boolean;
}

export interface MotoLeaderboardEntry {
  rank: number;
  name: string;
  avatar: string | null;
  guest: boolean;
  timeMs: number;
  bike: string;
  at: string;
}

export type MotoPeriod = 'all' | 'week' | 'day';

export interface MotoLeaderboard {
  levelId: string;
  period: MotoPeriod;
  entries: MotoLeaderboardEntry[];
  me: { bestMs: number; rank: number | null } | null;
}

export interface MotoGarage {
  coins: number;
  bike: string;
  bikes: string[];
  upgrades: Record<string, number>;
  paint: string;
  paints: string[];
}

export interface MotoProgress {
  levels: Record<string, { stars: number; bestMs: number | null }>;
  totalStars: number;
  garage: MotoGarage;
}

export const motoUpgradeSchema = z.object({ part: z.enum(['motor', 'suspension', 'gomas']) });
export const motoBikeSchema = z.object({ bike: z.string().min(1).max(20) });
export const motoPaintSchema = z.object({ paint: z.string().min(1).max(20) });
