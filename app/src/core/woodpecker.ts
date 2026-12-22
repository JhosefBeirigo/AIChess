// Método Woodpecker (§3.8): um conjunto fixo, resolvido em ciclos com prazo cada vez menor,
// com folga entre os ciclos. Regras puras; o estado vem do fold.
import type { Attempt, CycleResult, Woodpecker } from './fold';
import type { Puzzle } from './types';

/**
 * Prazo-alvo de cada ciclo, em dias: cronograma clássico de Smith e Tikkanen com ciclo 1 de
 * 4 semanas, prazo cada vez menor. Cada volta deve levar metade do tempo da anterior; enquanto
 * isso é possível, o tempo por dia fica parecido, e nos ciclos finais ele sobe (piso FLOOR_SEC).
 */
export const CYCLE_DAYS = [28, 14, 7, 4, 3, 2, 1];
export const MAX_CYCLES = CYCLE_DAYS.length;
/** Dias de folga obrigatórios depois de cada ciclo (consolidação). */
export const REST_DAYS = 1;
/** Um erro soma 30 s ao tempo do ciclo, para que chutar não encurte o ciclo [Projeto]. */
export const PENALTY_MS = 30_000;
/** Faixa de acerto ideal no ciclo 1: abaixo, o conjunto está difícil demais; acima, fácil demais. */
export const CYCLE1_ACCURACY = { lo: 0.65, hi: 0.85 };
/**
 * Tentativas do ciclo 1 antes de avaliar a faixa de acerto (com menos, o ruído domina). O aviso usa
 * o acerto projetado para o conjunto inteiro (cycle1Projection), não o bruto: o ciclo 1 vai na
 * ordem do material, do mais fácil ao mais difícil dentro de cada tema.
 */
export const CYCLE1_CHECK_AFTER = 30;
/** Resolver o conjunto inteiro num único dia encerra o método, com este acerto mínimo [Projeto]. */
export const MASTERY_ACCURACY = 0.85;
/** Tamanho do conjunto: 250–300 para quem trabalha, 500–1000 para quem tem mais tempo. */
export const SIZE = { min: 100, max: 1000, step: 25 };
export const HOURS_OPTIONS = [2, 3, 5, 7, 10];
/**
 * Folga sobre a média diária das horas escolhidas, para os ciclos curtos (5 e 6), que pedem mais
 * por dia [Projeto]: a sugestão cabe em até 1,5× a média diária em todos os ciclos antes do 7º.
 */
export const DAY_SLACK = 1.5;
/** Tempo por puzzle no ciclo 1 (calculando a linha inteira) antes de haver histórico. */
export const DEFAULT_SEC = 90;

export const resultMs = (r: { success: boolean; timeMs: number }) => r.timeMs + (r.success ? 0 : PENALTY_MS);

/** Fim do método: o conjunto inteiro num único dia (do ciclo 2 em diante) ou o 7º ciclo concluído. */
export function woodpeckerFinished(w: Pick<Woodpecker, 'cycles' | 'puzzles'>): boolean {
  const last = w.cycles.at(-1);
  if (!last) return false;
  if (w.cycles.length >= MAX_CYCLES) return true;
  return w.cycles.length >= 2 && last.startDay === last.endDay && last.correct / w.puzzles.length >= MASTERY_ACCURACY;
}

export interface CyclePlan {
  cycle: number; // 1..7
  targetDays: number;
  startDay: number | null; // dia da primeira tentativa do ciclo
  dayOfCycle: number; // 1 = primeiro dia
  late: boolean; // passou do prazo-alvo
  done: number; // puzzles já resolvidos no ciclo
  remaining: number;
  doneToday: number;
  /** meta de hoje (conta os já feitos hoje): o que falta dividido pelos dias que restam no prazo */
  dailyGoal: number;
  /** hoje é folga entre ciclos: o próximo começa neste dia */
  restUntil: number | null;
  elapsedMs: number; // tempo do ciclo até agora (com penalidades)
  targetMs: number | null; // metade do tempo do ciclo anterior
  accuracy: number; // acerto do ciclo até agora
}

export function cyclePlan(w: Woodpecker, day: number): CyclePlan {
  const cycle = w.cycles.length + 1;
  const targetDays = CYCLE_DAYS[Math.min(cycle, MAX_CYCLES) - 1];
  const size = w.puzzles.length;
  const results = [...w.current.values()];
  const doneToday = results.filter((r) => r.day === day).length;
  const startDay = results.length ? results.reduce((m, r) => Math.min(m, r.day), Infinity) : null;
  // nunca negativo (viagem para oeste pode trazer o "hoje" para antes do início)
  const elapsed = startDay === null ? 0 : Math.max(0, day - startDay);
  const daysLeft = Math.max(1, targetDays - elapsed);
  const atDayStart = size - (results.length - doneToday);
  const late = elapsed >= targetDays;
  // ritmo do prazo; atrasado, a meta volta a esse ritmo em vez de pedir tudo num dia, e no prazo
  // nunca passa do dobro dele (quem adiou não recebe uma meta impossível)
  const pace = Math.ceil(size / targetDays);
  const last = w.cycles.at(-1);
  return {
    cycle,
    targetDays,
    startDay,
    dayOfCycle: elapsed + 1,
    late,
    done: results.length,
    remaining: size - results.length,
    doneToday,
    dailyGoal: Math.min(atDayStart, late ? pace : Math.min(Math.ceil(atDayStart / daysLeft), 2 * pace)),
    restUntil: last && !results.length && day <= last.endDay + REST_DAYS ? last.endDay + REST_DAYS + 1 : null,
    elapsedMs: results.reduce((t, r) => t + resultMs(r), 0),
    targetMs: last ? last.totalMs / 2 : null,
    accuracy: results.length ? results.filter((r) => r.success).length / results.length : 0,
  };
}

/** Acerto esperado pelo Elo num puzzle de rating `rating` para quem tem rating `R`. */
export const expectedScore = (rating: number, R: number) => 1 / (1 + 10 ** ((rating - R) / 400));

/**
 * Acerto projetado para o ciclo 1 inteiro: o acerto até agora corrigido pela diferença entre a
 * dificuldade esperada do que já foi feito e a do conjunto todo. Sem a correção, as primeiras
 * tentativas (as mais fáceis de cada tema) dariam "fácil demais" com frequência. Nulo antes de
 * CYCLE1_CHECK_AFTER tentativas ou fora do ciclo 1.
 */
export function cycle1Projection(w: Pick<Woodpecker, 'cycles' | 'current' | 'puzzles'>, R: number): number | null {
  if (w.cycles.length > 0 || w.current.size < CYCLE1_CHECK_AFTER) return null;
  const rating = new Map(w.puzzles.map((p) => [p.id, p.rating]));
  const done = [...w.current.entries()];
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const acc = done.filter(([, r]) => r.success).length / done.length;
  const expDone = mean(done.map(([id]) => expectedScore(rating.get(id) ?? R, R)));
  const expAll = mean(w.puzzles.map((p) => expectedScore(p.rating, R)));
  return Math.min(1, Math.max(0, acc + expAll - expDone));
}

/**
 * Margem do aviso, em erros-padrão: com 30 tentativas o acerto oscila uns ±8 pontos por acaso, e
 * sem margem 1 em cada 4 usuários bem calibrados veria um aviso falso em algum momento [Projeto].
 */
export const CYCLE1_MARGIN_SE = 1.5;

/** Acerto (projetado) do ciclo 1 fora da faixa ideal de 65–85%, além do que o acaso explica. */
export function cycle1Warning(w: Pick<Woodpecker, 'cycles' | 'current' | 'puzzles'>, R: number): 'hard' | 'easy' | null {
  const acc = cycle1Projection(w, R);
  if (acc === null) return null;
  const n = w.current.size;
  const margin = CYCLE1_MARGIN_SE * Math.sqrt(Math.max(acc * (1 - acc), 0.05) / n);
  return acc < CYCLE1_ACCURACY.lo - margin ? 'hard' : acc > CYCLE1_ACCURACY.hi + margin ? 'easy' : null;
}

/** Acerto final do ciclo 1 fora da faixa ideal (marcado no registro). */
export const cycle1OutOfRange = (correct: number, size: number) =>
  correct / size < CYCLE1_ACCURACY.lo || correct / size > CYCLE1_ACCURACY.hi;

/**
 * Esquecidos: puzzles acertados no ciclo anterior e errados neste (a definição registra os
 * esquecidos à parte dos erros). Nulo no ciclo 1, que não tem anterior.
 */
export function forgotten(prev: Pick<CycleResult, 'missed'> | undefined, missed: string[]): number | null {
  if (!prev) return null;
  const before = new Set(prev.missed);
  return missed.filter((id) => !before.has(id)).length;
}

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Ordem do ciclo: no 1º, a do material (tema a tema); do 2º em diante, embaralhada, para que
 * a resposta venha do padrão e não da sequência. A semente é o conjunto e o ciclo, então a
 * ordem é a mesma em todos os aparelhos e depois de recarregar.
 */
export function cycleOrder(w: Pick<Woodpecker, 'setId' | 'puzzles'>, cycle: number): Puzzle[] {
  if (cycle <= 1) return w.puzzles;
  const rng = seeded(hash(`${w.setId}:${cycle}`));
  const out = [...w.puzzles];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Segundos por puzzle no ciclo 1: mediana do Aprofundamento, que também calcula a linha inteira.
 * Os níveis I e D são um pouco mais difíceis que a faixa do Woodpecker, então a estimativa é
 * conservadora (sugere um conjunto um pouco menor do que as horas permitiriam).
 */
export function estimateSecPerPuzzle(attempts: Pick<Attempt, 'level' | 'timeMs'>[]): number {
  const times = attempts.filter((a) => a.level === 'I' || a.level === 'D').map((a) => a.timeMs).sort((a, b) => a - b);
  if (times.length < 10) return DEFAULT_SEC;
  return Math.min(300, Math.max(30, Math.round(times[Math.floor(times.length / 2)] / 1000)));
}

/**
 * Piso do tempo por puzzle já reconhecido (ler a posição e mover) [Projeto]. Sem ele, "metade do
 * tempo a cada ciclo" levaria a segundos impossíveis e o tempo por dia pareceria constante.
 */
export const FLOOR_SEC = 10;

/** Minutos por dia estimados em cada ciclo: tempo por puzzle cai pela metade até o piso. */
export const cycleMinutes = (size: number, secPerPuzzle: number): number[] =>
  CYCLE_DAYS.map((days, i) => (size * Math.max(secPerPuzzle / 2 ** i, FLOOR_SEC)) / days / 60);

/**
 * Tamanho sugerido: o que cabe nas horas por semana durante as 4 semanas do ciclo 1, limitado
 * para que os ciclos 2 a 6 caibam em até DAY_SLACK × a média diária das mesmas horas (o 7º,
 * tudo num dia, é o dia de esforço).
 */
export function suggestSize(hoursPerWeek: number, secPerPuzzle: number, available: number): number {
  const max = Math.min(SIZE.max, available);
  const raw = (hoursPerWeek * 3600 * (CYCLE_DAYS[0] / 7)) / secPerPuzzle;
  const dayMin = (hoursPerWeek * 60 * DAY_SLACK) / 7;
  const fit = Math.min(
    ...CYCLE_DAYS.slice(0, -1).map((days, i) => (dayMin * 60 * days) / Math.max(secPerPuzzle / 2 ** i, FLOOR_SEC)),
  );
  return clampSize(Math.floor(Math.min(raw, fit) / SIZE.step) * SIZE.step, max);
}

export const clampSize = (n: number, available: number): number =>
  Math.max(Math.min(SIZE.min, available), Math.min(n, SIZE.max, available));
