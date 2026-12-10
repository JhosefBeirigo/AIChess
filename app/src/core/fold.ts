// O estado é o fold dos eventos ordenados por (ts, id) (§4.4). Decisões já tomadas
// (themeStarted, phaseDecision) são aplicadas como estão e nunca reavaliadas.
import { THEMES, themeByKey } from './curriculum';
import { cutFor, dayOf, eloUpdate } from './rules';
import type { AppEvent, AttemptPayload, ErrorCategory, Phase, Puzzle, SettingKey, ThemeStarted } from './types';

export const INTERVALS = [1, 3, 7, 21];
export const QUOTA = { immersion: 50, deepening: 15, retest: 30, weak: 15, themeError: 15, extra: 20 };

export type Attempt = AttemptPayload & { id: string; ts: number; unique: boolean };

export interface Card {
  puzzleId: string;
  theme: string;
  basic: boolean;
  len: number;
  cutMs: number; // corte do tema quando a ficha foi criada
  box: number; // 1..4
  due: number; // dia de calendário
  since: number; // ts da entrada na caixa atual
}

export interface Progress {
  index: number;
  start: ThemeStarted;
  startTs: number;
  phase: Phase;
  extensions: number;
  early: boolean;
  passed: boolean;
  daysDone: number; // dias concluídos na fase atual
  count: { quota: number; retest: number; weak: number; themeError: number };
  immersion: Attempt[]; // Básicos inéditos que contam para a métrica
  retest: Attempt[];
  served: { theme: number; defense: number };
}

export interface CycleResult {
  totalMs: number;
  correct: number;
  singleSession: boolean;
  day: number;
}

export interface Woodpecker {
  setId: string;
  block: number;
  puzzles: Puzzle[];
  cycles: CycleResult[];
  current: Map<string, { success: boolean; timeMs: number; sessionId: string }>;
}

export interface State {
  R: number;
  ratingKnown: boolean;
  rated: number;
  rt: Record<string, number>;
  goals: Record<string, number>; // meta de acerto do último ciclo de cada tema
  rtCount: Record<string, number>;
  settings: Partial<Record<SettingKey, number | boolean>>;
  seen: Map<string, { lastTs: number; lastCorrectTs: number }>;
  blocked: Set<string>; // reservados para reteste ou Woodpecker: não contam como inéditos disponíveis
  excluded: Set<string>;
  cards: Map<string, Card>;
  themeIndex: number;
  progress: Progress | null;
  repeat: { theme: string; rt0: number } | null;
  done: Record<string, { pending: boolean; deferred?: boolean }>;
  history: Record<string, Attempt[]>; // primeiras tentativas por tema
  woodpecker: Woodpecker | null;
  blocksDone: Set<number>;
  placement: Attempt[];
  lastDayCounted: number;
  lastActivityDay: number | null;
  extraByDay: Map<number, number>;
  reviewTimes: number[];
  categories: Record<ErrorCategory, number>;
  ratingHistory: { ts: number; R: number }[];
  daysStudied: Set<number>;
  introSeen: Map<string, string[]>; // apresentações vistas -> ids dos exemplos
}

export const initialState = (): State => ({
  R: 1200,
  ratingKnown: false,
  rated: 0,
  rt: {},
  goals: {},
  rtCount: {},
  settings: {},
  seen: new Map(),
  blocked: new Set(),
  excluded: new Set(),
  cards: new Map(),
  themeIndex: 0,
  progress: null,
  repeat: null,
  done: {},
  history: {},
  woodpecker: null,
  blocksDone: new Set(),
  placement: [],
  lastDayCounted: -1,
  lastActivityDay: null,
  extraByDay: new Map(),
  reviewTimes: [],
  categories: { visualization: 0, unknownPattern: 0, defenseIgnored: 0, rush: 0 },
  ratingHistory: [],
  daysStudied: new Set(),
  introSeen: new Map(),
});

export const sortEvents = (events: AppEvent[]): AppEvent[] =>
  [...events].sort((a, b) => a.ts - b.ts || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

export const cutMsOf = (s: State): number => (s.settings.cutMs as number | undefined) ?? 20_000;

export function dayQuotaMet(p: Progress): boolean {
  if (p.phase === 'immersion') return p.count.quota >= QUOTA.immersion;
  if (p.phase === 'deepening') return p.count.quota >= QUOTA.deepening;
  return p.count.retest >= QUOTA.retest && p.count.weak >= QUOTA.weak;
}

const resetCount = () => ({ quota: 0, retest: 0, weak: 0, themeError: 0 });

function applyLeitner(s: State, a: Attempt, day: number) {
  if (a.level === 'N' || a.level === 'W') return;
  const card = s.cards.get(a.puzzleId);
  if (!a.success || a.hint) {
    s.cards.set(a.puzzleId, {
      puzzleId: a.puzzleId,
      theme: card?.theme ?? a.theme,
      basic: card?.basic ?? a.level === 'B',
      len: a.len,
      cutMs: card?.cutMs ?? (s.progress?.start.theme === a.theme ? s.progress.start.cutMs : cutMsOf(s)),
      box: 1,
      due: day + INTERVALS[0],
      since: a.ts,
    });
    return;
  }
  if (!card || card.due > day) return; // revisão antecipada com acerto não muda nada
  const slow = card.basic && a.timeMs >= cutFor(card.len, card.cutMs);
  if (card.box === INTERVALS.length) {
    if (!slow) s.cards.delete(card.puzzleId);
    else s.cards.set(card.puzzleId, { ...card, due: day + INTERVALS[card.box - 1], since: a.ts });
    return;
  }
  const box = card.box + 1;
  s.cards.set(card.puzzleId, { ...card, box, due: day + INTERVALS[box - 1], since: a.ts });
}

function applyAttempt(s: State, id: string, ts: number, p: AttemptPayload) {
  // com dica: não entra em rating, métrica nem histórico do tema (mas o puzzle conta como visto)
  const unique = !p.reuse && !p.hint && !s.seen.has(p.puzzleId);
  const solved = p.success && !p.hint;
  const a: Attempt = { ...p, id, ts, unique };
  const day = dayOf(ts, p.tzOffset);
  const prev = s.seen.get(p.puzzleId);
  s.seen.set(p.puzzleId, { lastTs: ts, lastCorrectTs: solved ? ts : (prev?.lastCorrectTs ?? 0) });
  s.lastActivityDay = day;
  s.daysStudied.add(day);

  applyLeitner(s, a, day);
  if (p.level === 'L') s.reviewTimes.push(p.timeMs);
  if (p.slot === 'placement') s.placement.push(a);

  if (unique && p.level !== 'L' && p.level !== 'N') {
    s.R = eloUpdate(s.R, p.puzzleRating, p.success, s.rated < 50 ? 32 : 16);
    s.rated++;
    s.ratingHistory.push({ ts, R: s.R });
    if (s.rt[p.theme] !== undefined) {
      const n = s.rtCount[p.theme] ?? 0;
      s.rt[p.theme] = eloUpdate(s.rt[p.theme], p.puzzleRating, p.success, n < 20 ? 32 : 16);
      s.rtCount[p.theme] = n + 1;
    }
    (s.history[p.theme] ??= []).push(a);
  }

  const w = s.woodpecker;
  if (p.level === 'W' && w && p.setId === w.setId && p.cycle === w.cycles.length + 1) {
    if (!w.current.has(p.puzzleId))
      w.current.set(p.puzzleId, { success: solved, timeMs: p.timeMs, sessionId: p.sessionId });
  }

  if (p.slot === 'extra') s.extraByDay.set(day, (s.extraByDay.get(day) ?? 0) + 1);

  const prog = s.progress;
  if (!prog || ts < prog.startTs || p.phase !== prog.phase) return;
  const theme = prog.start.theme;
  if (p.slot === 'defense') prog.served.defense++;
  if (p.theme === theme && (p.slot === 'quota' || p.slot === 'extra')) {
    prog.served.theme++;
    if (prog.phase === 'immersion' && p.level === 'B' && unique) prog.immersion.push(a);
  }
  if (p.slot === 'retest' && unique) prog.retest.push(a);

  if (day === s.lastDayCounted) return; // no máximo 1 dia de fase por dia de calendário
  if (p.slot === 'quota' && p.theme === theme) prog.count.quota++;
  else if (p.slot === 'retest') prog.count.retest++;
  else if (p.slot === 'weak') prog.count.weak++;
  else if (p.slot === 'themeError') prog.count.themeError++;
  else return;
  if (dayQuotaMet(prog)) {
    prog.daysDone++;
    prog.count = resetCount();
    s.lastDayCounted = day;
  }
}

/** Critério de encerramento do Woodpecker (§3.8). */
export const WOODPECKER_MAX_CYCLES = 8;

export function woodpeckerFinished(w: Pick<Woodpecker, 'cycles' | 'puzzles'>): boolean {
  const last = w.cycles.at(-1);
  if (!last) return false;
  // [Projeto] válvula de saída: sem ela, acerto < 85% prenderia o currículo no Woodpecker
  if (w.cycles.length >= WOODPECKER_MAX_CYCLES) return true;
  const acc = last.correct / w.puzzles.length;
  if (last.singleSession && acc >= 0.9) return true;
  const prev = w.cycles.at(-2);
  return !!prev && (prev.totalMs - last.totalMs) / prev.totalMs < 0.1 && acc >= 0.85;
}

export function apply(s: State, e: AppEvent): State {
  switch (e.type) {
    case 'attempt':
      applyAttempt(s, e.id, e.ts, e.payload);
      break;
    case 'errorTagged':
      s.categories[e.payload.category]++;
      break;
    case 'settingSet':
      s.settings[e.payload.key] = e.payload.value;
      if (e.payload.key === 'rating') {
        s.R = e.payload.value as number;
        s.ratingKnown = true;
        s.ratingHistory.push({ ts: e.ts, R: s.R });
      }
      break;
    case 'placementDone':
      s.R = e.payload.R;
      s.ratingKnown = true;
      s.ratingHistory.push({ ts: e.ts, R: s.R });
      break;
    case 'puzzleExcluded':
      // o card de revisão fica guardado (os seletores ignoram excluídos), para a exclusão poder ser desfeita
      if (e.payload.undo) s.excluded.delete(e.payload.puzzleId);
      else s.excluded.add(e.payload.puzzleId);
      break;
    case 'themeStarted': {
      if (s.progress) break;
      const st = e.payload;
      const index = THEMES.findIndex((t) => t.key === st.theme);
      const valid = st.cycle === 1 ? !s.repeat && index === s.themeIndex : s.repeat?.theme === st.theme;
      if (!valid) break;
      s.rt[st.theme] ??= st.rt0;
      s.goals[st.theme] = st.goal;
      st.reservedIds.forEach((id) => s.blocked.add(id));
      s.repeat = null;
      s.progress = {
        index,
        start: st,
        startTs: e.ts,
        phase: 'immersion',
        extensions: 0,
        early: false,
        passed: false,
        daysDone: 0,
        count: resetCount(),
        immersion: [],
        retest: [],
        served: { theme: 0, defense: 0 },
      };
      break;
    }
    case 'phaseDecision': {
      const d = e.payload;
      const p = s.progress;
      if (!p || p.start.theme !== d.theme || p.start.cycle !== d.cycle || p.phase !== d.from) break;
      if (p.extensions !== d.extensions) break;
      if (d.decision === 'extend') p.extensions++;
      else if (d.decision === 'toDeepening' || d.decision === 'toConsolidation') {
        p.phase = d.decision === 'toDeepening' ? 'deepening' : 'consolidation';
        p.daysDone = 0;
        p.count = resetCount();
        p.early ||= !!d.early;
        p.passed ||= !!d.passed;
      } else if (d.decision === 'repeatCycle') {
        s.repeat = { theme: d.theme, rt0: p.start.rt0 };
        s.progress = null;
      } else {
        s.done[d.theme] = { pending: !!d.pending, deferred: d.deferred };
        s.themeIndex = p.index + 1;
        s.progress = null;
      }
      break;
    }
    case 'introSeen':
      if (s.introSeen.has(e.payload.key)) break;
      s.introSeen.set(e.payload.key, e.payload.exampleIds);
      // exemplos resolvidos na apresentação não voltam como puzzles inéditos
      e.payload.exampleIds.forEach((id) => s.blocked.add(id));
      break;
    case 'woodpeckerCreated':
      if (s.woodpecker || s.blocksDone.has(e.payload.block)) break;
      e.payload.puzzles.forEach((p) => s.blocked.add(p.id));
      s.woodpecker = { ...e.payload, cycles: [], current: new Map() };
      break;
    case 'woodpeckerCycleDone': {
      const w = s.woodpecker;
      const c = e.payload;
      if (!w || w.setId !== c.setId || c.cycle !== w.cycles.length + 1) break;
      w.cycles.push({
        totalMs: c.totalMs,
        correct: c.correct,
        singleSession: c.singleSession,
        day: dayOf(e.ts, c.tzOffset),
      });
      w.current = new Map();
      if (woodpeckerFinished(w)) {
        s.blocksDone.add(w.block);
        s.woodpecker = null;
      }
      break;
    }
  }
  return s;
}

/** Um evento malformado (ex.: backup antigo) é ignorado em vez de quebrar o estado inteiro. */
export const fold = (events: AppEvent[]): State =>
  sortEvents(events).reduce((s, e) => {
    try {
      return apply(s, e);
    } catch (err) {
      console.warn('evento ignorado', e.id, err);
      return s;
    }
  }, initialState());

/** Bloco (1–4) concluído que ainda não teve Woodpecker. */
export function woodpeckerDue(s: State): number | null {
  for (let block = 1; block <= 4; block++) {
    if (s.blocksDone.has(block)) continue;
    if (THEMES.filter((t) => t.block === block).every((t) => s.done[t.key])) return block;
  }
  return null;
}

export const inSimulation = (s: State): boolean =>
  s.themeIndex >= THEMES.length && !s.progress && !s.repeat && woodpeckerDue(s) === null;

/** Taxa de acerto nas últimas 50 primeiras tentativas do tema. */
export function recentAccuracy(s: State, theme: string): number {
  const h = (s.history[theme] ?? []).slice(-50);
  return h.length ? h.filter((a) => a.success).length / h.length : 0;
}

export function weakestTheme(s: State): string | null {
  const studied = Object.keys(s.done).filter((k) => themeByKey(k));
  if (!studied.length) return null;
  return studied.reduce((w, k) => (recentAccuracy(s, k) < recentAccuracy(s, w) ? k : w));
}

/** Apresentação pendente antes de continuar o treino: tema novo, Woodpecker ou Simulação. */
export function pendingIntro(s: State): string | null {
  let key: string | null = null;
  if (s.woodpecker) key = s.woodpecker.cycles.length === 0 && s.woodpecker.current.size === 0 ? `woodpecker-${s.woodpecker.block}` : null;
  else if (s.progress) key = s.progress.start.cycle === 1 && s.progress.daysDone === 0 && s.progress.phase === 'immersion' && s.progress.count.quota === 0 ? s.progress.start.theme : null;
  else if (inSimulation(s)) key = 'simulation';
  return key && !s.introSeen.has(key) ? key : null;
}

/** Puzzles que precisam estar copiados no aparelho: fichas Leitner, reteste reservado e exemplos. */
export function referencedPuzzleIds(s: State): Set<string> {
  const ids = new Set<string>(s.cards.keys());
  s.progress?.start.reservedIds.forEach((id) => ids.add(id));
  s.introSeen.forEach((ex) => ex.forEach((id) => ids.add(id)));
  return ids;
}
