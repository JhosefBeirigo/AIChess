// Regras numéricas puras: calendário, Elo, faixas e métrica de avanço (§2.4, §3.2).
import type { AttemptPayload, Band, Level } from './types';

export const DAY_MS = 86_400_000;

/** Dia de calendário (número inteiro) no fuso do evento, com virada às 04:00. */
export const dayOf = (ts: number, tzOffset: number): number =>
  Math.floor((ts + tzOffset * 60_000 - 4 * 3_600_000) / DAY_MS);

export const tzOffsetNow = (ts = Date.now()): number => -new Date(ts).getTimezoneOffset();

export const expected = (userR: number, puzzleR: number): number => 1 / (1 + 10 ** ((puzzleR - userR) / 400));

export const eloUpdate = (r: number, puzzleR: number, success: boolean, k: number): number =>
  Math.max(400, r + k * ((success ? 1 : 0) - expected(r, puzzleR)));

export function basicBand(rt0: number, minB: number, shift = 0): Band {
  return { lo: Math.max(rt0 - 600 - shift, minB), hi: Math.max(rt0 - 300 - shift, minB + 300) };
}

/** Meta de acerto; ajustada quando o clamp tira a faixa do nível básico (§2.4). */
export function bandGoal(rt0: number, band: Band): number {
  if (band.hi <= rt0 - 200) return 0.9;
  return Math.min(0.9, Math.round((expected(rt0, (band.lo + band.hi) / 2) - 0.05) * 100) / 100);
}

export function levelBand(level: Level, rt: number, r: number, basic: Band): Band {
  if (level === 'B') return basic;
  if (level === 'W') return { lo: r - 300, hi: r - 100 };
  if (level === 'D') return { lo: rt, hi: rt + 250 };
  return { lo: rt - 200, hi: rt };
}

export const BLOCK = 30;
export const cutFor = (len: number, cutMs: number): number => (len <= 1 ? cutMs : cutMs * 1.5);

export interface Metric {
  n: number;
  correct: number;
  fast: number;
  accuracy: number;
  fastRate: number;
  accuracyOk: boolean;
  timeOk: boolean;
  passed: boolean;
}

export function metric(
  block: Pick<AttemptPayload, 'success' | 'timeMs' | 'len'>[],
  goal: number,
  cutMs: number,
): Metric {
  const n = block.length;
  const right = block.filter((a) => a.success);
  const correct = right.length;
  const fast = right.filter((a) => a.timeMs < cutFor(a.len, cutMs)).length;
  const accuracy = n ? correct / n : 0;
  const fastRate = correct ? fast / correct : 0;
  const accuracyOk = n > 0 && correct >= Math.ceil(goal * n - 1e-9);
  const timeOk = correct > 0 && fastRate >= 0.8 - 1e-9;
  return { n, correct, fast, accuracy, fastRate, accuracyOk, timeOk, passed: accuracyOk && timeOk };
}

/** Blocos consecutivos e completos de 30, na ordem das tentativas. */
export function fullBlocks<T>(items: T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i + BLOCK <= items.length; i += BLOCK) out.push(items.slice(i, i + BLOCK));
  return out;
}

export function percentile(values: number[], p: number): number {
  const s = [...values].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)] : 0;
}
