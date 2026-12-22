// Seletor de sessão (§3.5, §3.6, §2.6, §3.8). Função pura: recebe o estado, os pacotes
// carregados e o contexto da sessão; devolve o próximo puzzle ou o que falta para decidir.
import { DOUBLE, MIX, THEMES, themeByKey } from './curriculum';
import type { Card, State } from './fold';
import { cutMsOf, dayQuotaMet, inSimulation, QUOTA, recentAccuracy, weakestTheme, woodpeckerDue } from './fold';
import { basicBand, dayOf, levelBand } from './rules';
import type { AttemptPayload, Band, Level, Puzzle, Slot } from './types';
import { cycleOrder, cyclePlan } from './woodpecker';

export type Packs = Record<string, Puzzle[]>;

export interface SessionCtx {
  id: string;
  startTs: number;
  now: number;
  tzOffset: number;
  ceilingMs: number;
  reviewMs: number; // tempo gasto em revisões nesta sessão
  warmupMs: number; // tempo gasto no aquecimento de retorno de pausa
  reviewOnly: boolean;
  warmup: boolean;
  continueExtra: boolean; // usuário aceitou "continuar" após a cota do tema
  continueCycle?: boolean; // usuário aceitou "continuar o ciclo" após a meta do Woodpecker
  lookup: Map<string, Puzzle>; // puzzles copiados no dispositivo
  rng: () => number;
}

export interface Pick {
  kind: 'puzzle';
  puzzle: Puzzle;
  theme: string;
  phase: AttemptPayload['phase'];
  level: Level;
  slot: Slot;
  reuse: boolean;
  calcRequired: boolean;
  userRating: number;
  setId?: string;
  cycle?: number;
}

export type Next =
  | Pick
  | { kind: 'needPack'; theme: string }
  | { kind: 'offerExtra' }
  | { kind: 'done'; reason: 'ceiling' | 'quota' | 'reviewOnly' | 'woodpeckerRest' | 'extraLimit' | 'empty' };

const REVIEW_SHARE = 0.3;
const WARMUP_MS = 15 * 60_000;
const DEFENSE = 'defensiveMove';

export const today = (ctx: SessionCtx) => dayOf(ctx.now, ctx.tzOffset);

export function dueCards(s: State, day: number): Card[] {
  return [...s.cards.values()]
    .filter((c) => c.due <= day && !s.excluded.has(c.puzzleId))
    .sort((a, b) => a.due - b.due || a.since - b.since);
}

/** Acúmulo de revisões maior que 3 tetos → sessão só de revisão (§3.5). */
export function backlogTooBig(s: State, day: number, ceilingMs: number): boolean {
  const times = [...s.reviewTimes].sort((a, b) => a - b);
  const perCeiling = times.length >= 10 ? ceilingMs / times[Math.floor(times.length / 2)] : 40;
  return dueCards(s, day).length > 3 * perCeiling;
}

export const pauseDays = (s: State, day: number): number =>
  s.lastActivityDay === null ? 0 : day - s.lastActivityDay - 1;

const variantKey = (p: Puzzle) => p.v.join('/');

/** Escolhe a variante de menor cobertura; desempate aleatório (§3.6 passo 3). */
function pickVariant(s: State, theme: string, pool: Puzzle[], rng: () => number): Puzzle {
  const cover = new Map<string, number>();
  for (const a of s.history[theme] ?? []) {
    const k = a.v.join('/');
    cover.set(k, (cover.get(k) ?? 0) + 1);
  }
  let min = Infinity;
  for (const p of pool) min = Math.min(min, cover.get(variantKey(p)) ?? 0);
  const best = pool.filter((p) => (cover.get(variantKey(p)) ?? 0) === min);
  return best[Math.floor(rng() * best.length)];
}

const inBand = (p: Puzzle, b: Band) => p.rating >= b.lo && p.rating <= b.hi;

export function widenings(level: Level, band: Band): Band[] {
  if (level === 'B')
    return [band, { lo: band.lo - 100, hi: band.hi }, { lo: band.lo - 200, hi: band.hi }, { lo: band.lo - 300, hi: band.hi + 50 }];
  return [0, 100, 200, 300].map((d) => ({ lo: band.lo - d, hi: band.hi + d }));
}

interface Want {
  theme: string;
  pack: Puzzle[];
  prof: 'B' | 'G';
  band: Band;
  level: Level;
  subtype?: string;
  allowReuse: boolean;
  exclude?: Set<string>;
}

/** Visto nesta sessão: não repetir na mesma sessão. */
const seenThisSession = (s: State, id: string, ctx: SessionCtx) => (s.seen.get(id)?.lastTs ?? -1) >= ctx.startTs;

/**
 * (a) inéditos na faixa; (b) alargamento; (c) reuso dos acertados há mais tempo e não vistos
 * há 30 dias (§3.6). Se `allowReuse`, há ainda (d) último recurso, para o treino nunca travar
 * quando o pacote se esgota: o puzzle mais próximo da faixa, de qualquer perfil, preferindo
 * inéditos e depois os vistos há mais tempo, sem repetir na sessão.
 */
export function choose(s: State, w: Want, ctx: SessionCtx): { puzzle: Puzzle; reuse: boolean } | null {
  const base = (p: Puzzle) =>
    !s.excluded.has(p.id) && !s.blocked.has(p.id) && !w.exclude?.has(p.id) && (w.subtype === undefined || p.v[2] === w.subtype);
  const usable = w.pack.filter((p) => base(p) && p.prof.includes(w.prof));
  for (const band of widenings(w.level, w.band)) {
    const pool = usable.filter((p) => inBand(p, band) && !s.seen.has(p.id));
    if (pool.length) return { puzzle: pickVariant(s, w.theme, pool, ctx.rng), reuse: false };
  }
  if (!w.allowReuse) return null;
  const limit = ctx.now - 30 * 86_400_000;
  const wide = widenings(w.level, w.band).at(-1)!;
  const reuse = usable
    .filter((p) => {
      const seen = s.seen.get(p.id);
      return inBand(p, wide) && seen && seen.lastCorrectTs > 0 && seen.lastTs < limit;
    })
    .sort((a, b) => s.seen.get(a.id)!.lastCorrectTs - s.seen.get(b.id)!.lastCorrectTs);
  if (reuse.length) return { puzzle: reuse[0], reuse: true };

  const center = (w.band.lo + w.band.hi) / 2;
  const rank = (p: Puzzle) => {
    const seen = s.seen.get(p.id);
    // inéditos do perfil pedido < inéditos de outro perfil < vistos (mais antigos primeiro)
    const tier = seen ? 2 : p.prof.includes(w.prof) ? 0 : 1;
    return [tier, tier === 2 ? seen!.lastTs : Math.abs(p.rating - center)];
  };
  let best: Puzzle | null = null;
  let bestRank: number[] = [];
  for (const p of w.pack) {
    if (!base(p) || seenThisSession(s, p.id, ctx)) continue;
    const r = rank(p);
    if (!best || r[0] < bestRank[0] || (r[0] === bestRank[0] && r[1] < bestRank[1])) {
      best = p;
      bestRank = r;
    }
  }
  if (!best) return null;
  // fora da faixa alargada ou de outro perfil: serve para a cota, mas não entra na métrica nem no Elo
  const offBand = !inBand(best, wide) || !best.prof.includes(w.prof);
  return { puzzle: best, reuse: s.seen.has(best.id) || offBand };
}

function reviewPick(s: State, ctx: SessionCtx, card: Card): Pick | null {
  const puzzle = ctx.lookup.get(card.puzzleId);
  if (!puzzle) return null;
  return {
    kind: 'puzzle',
    puzzle,
    theme: card.theme,
    phase: s.progress?.phase ?? 'simulation',
    level: 'L',
    slot: 'review',
    reuse: true,
    calcRequired: false,
    userRating: s.rt[card.theme] ?? s.R,
  };
}

/** Nivelamento adaptativo com 20 puzzles do `mix` (§2.4). */
export function placementTarget(s: State): number {
  let r = 1200;
  s.placement.forEach((a, i) => (r += (a.success ? 1 : -1) * (i < 5 ? 200 : 100)));
  return Math.max(400, r);
}

export const placementResult = (s: State): number => {
  const last = s.placement.slice(-10);
  return Math.round(last.reduce((t, a) => t + a.puzzleRating, 0) / last.length);
};

function placement(s: State, packs: Packs, ctx: SessionCtx): Next {
  const pack = packs[MIX];
  if (!pack) return { kind: 'needPack', theme: MIX };
  const target = placementTarget(s);
  const pool = pack.filter((p) => !s.seen.has(p.id) && !s.excluded.has(p.id));
  pool.sort((a, b) => Math.abs(a.rating - target) - Math.abs(b.rating - target));
  const near = pool.slice(0, 20);
  if (!near.length) return { kind: 'done', reason: 'empty' };
  return {
    kind: 'puzzle',
    puzzle: near[Math.floor(ctx.rng() * near.length)],
    theme: MIX,
    phase: 'placement',
    level: 'N',
    slot: 'placement',
    reuse: false,
    calcRequired: false,
    userRating: target,
  };
}

/**
 * Woodpecker (§3.8): folga depois de cada ciclo; meta do dia = o que falta dividido pelos dias
 * que restam no prazo do ciclo; passar da meta é permitido ("continuar"). O ciclo 1 vai na
 * ordem do material e pede o cálculo da linha inteira; os seguintes embaralham e não pedem.
 */
function woodpecker(s: State, ctx: SessionCtx): Next {
  const w = s.woodpecker!;
  const plan = cyclePlan(w, today(ctx));
  if (plan.restUntil !== null) return { kind: 'done', reason: 'woodpeckerRest' };
  if (plan.doneToday >= plan.dailyGoal && !ctx.continueCycle) return { kind: 'offerExtra' };
  const puzzle = cycleOrder(w, plan.cycle).find((p) => !w.current.has(p.id));
  if (!puzzle) return { kind: 'done', reason: 'empty' };
  const theme = puzzle.theme ?? s.progress?.start.theme ?? THEMES[0].key;
  return {
    kind: 'puzzle',
    puzzle,
    theme,
    phase: 'woodpecker',
    level: 'W',
    slot: 'woodpecker',
    reuse: w.cycles.length > 0,
    calcRequired: plan.cycle === 1,
    userRating: s.R,
    setId: w.setId,
    cycle: plan.cycle,
  };
}

const woodpeckerUsable = (s: State, p: Puzzle) =>
  p.prof.includes('G') && !s.seen.has(p.id) && !s.blocked.has(p.id) && !s.excluded.has(p.id);

/**
 * Faixa do conjunto: a W (R−300..R−100, acerto esperado de 85% a 64%), alargada só para o lado
 * mais fácil, até R−400 (≈ 91%) [Projeto]. Nunca sobe: com poucos inéditos na faixa (ratings
 * baixos), o conjunto fica menor, e abaixo de WP_SKIP_BELOW a montagem oferece pular o bloco.
 */
export const WP_EXTRA_LOW = 100;
/** Com menos inéditos que isso na faixa, o método não faz sentido: a montagem oferece pular [Projeto]. */
export const WP_SKIP_BELOW = 20;
type Tier = { down: number };
const IN_BAND: Tier[] = [{ down: 0 }, { down: 50 }, { down: WP_EXTRA_LOW }];
const inTier = (p: Puzzle, band: { lo: number; hi: number }, t: Tier) => p.rating >= band.lo - t.down && p.rating <= band.hi;

/** Inéditos (ids únicos) dos temas do bloco na faixa do Woodpecker: o tamanho máximo do conjunto. */
export function woodpeckerAvailable(s: State, block: number, packs: Packs): number {
  const band = levelBand('W', s.R, s.R, { lo: 0, hi: 0 });
  const ids = new Set<string>();
  for (const t of THEMES.filter((t) => t.block === block))
    for (const p of packs[t.key] ?? []) if (woodpeckerUsable(s, p) && inTier(p, band, IN_BAND.at(-1)!)) ids.add(p.id);
  return ids.size;
}

/**
 * Monta o conjunto: até `size` inéditos dos temas do bloco, só na faixa do Woodpecker (ver acima),
 * com peso dobrado para temas pendentes. Fica na ordem do material: tema a tema, na ordem do
 * currículo, do mais fácil ao mais difícil. Com poucos inéditos, devolve menos que `size`.
 */
export function buildWoodpecker(s: State, block: number, packs: Packs, rng: () => number, size: number): Puzzle[] | { needPack: string } {
  const themes = THEMES.filter((t) => t.block === block);
  for (const t of themes) if (!packs[t.key]) return { needPack: t.key };
  const band = levelBand('W', s.R, s.R, { lo: 0, hi: 0 });
  const weight = (k: string) => (s.done[k]?.pending ? 2 : 1);
  const total = themes.reduce((n, t) => n + weight(t.key), 0);
  // cotas por maior resto: somam exatamente `size`
  const raw = themes.map((t) => (size * weight(t.key)) / total);
  const quota = raw.map(Math.floor);
  const order = raw.map((r, i) => [r - Math.floor(r), i]).sort((a, b) => b[0] - a[0]);
  const extra = size - quota.reduce((a, b) => a + b, 0);
  for (let k = 0; k < extra; k++) quota[order[k][1]]++;

  const used = new Set<string>();
  const out: Puzzle[] = [];
  const take = (t: (typeof themes)[number], n: number, tiers: Tier[]) => {
    let got = 0;
    for (const tier of tiers) {
      if (got >= n) break;
      const pool = packs[t.key].filter((p) => woodpeckerUsable(s, p) && !used.has(p.id) && inTier(p, band, tier));
      for (const p of shuffle(pool, rng).slice(0, n - got)) {
        out.push({ ...p, theme: t.key });
        used.add(p.id);
        got++;
      }
    }
    return got;
  };
  // na faixa: cotas por tema; o que faltar num tema é completado pelos outros temas do bloco
  let missing = themes.reduce((m, t, i) => m + quota[i] - take(t, quota[i], IN_BAND), 0);
  for (const t of themes) if (missing > 0) missing -= take(t, missing, IN_BAND);
  const index = (p: Puzzle) => themes.findIndex((t) => t.key === p.theme);
  return out.sort((a, b) => index(a) - index(b) || a.rating - b.rating);
}

function shuffle<T>(a: T[], rng: () => number): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Fase de Simulação: 80% temas estudados com peso (1 − m) + 0,1, 20% `mix` (§2.6). */
export function simulationTheme(s: State, rng: () => number): string {
  const studied = Object.keys(s.done);
  if (!studied.length || rng() < 0.2) return MIX;
  const weights = studied.map((k) => ((1 - recentAccuracy(s, k)) + 0.1) * (s.done[k].pending ? 2 : 1));
  let x = rng() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < studied.length; i++) if ((x -= weights[i]) <= 0) return studied[i];
  return studied.at(-1)!;
}

export function next(s: State, packs: Packs, ctx: SessionCtx): Next {
  const day = today(ctx);
  if (ctx.now - ctx.startTs >= ctx.ceilingMs) return { kind: 'done', reason: 'ceiling' };
  if (!s.ratingKnown) return placement(s, packs, ctx);

  const due = dueCards(s, day).filter((c) => ctx.lookup.has(c.puzzleId));
  if (ctx.reviewOnly) {
    const pick = due[0] && reviewPick(s, ctx, due[0]);
    return pick || { kind: 'done', reason: 'reviewOnly' };
  }

  // Retorno de pausa: 15 min de revisão do tema atual (§3.1)
  const p = s.progress;
  if (ctx.warmup && p && ctx.warmupMs < WARMUP_MS) {
    const theme = p.start.theme;
    const card = [...s.cards.values()].find((c) => c.theme === theme && ctx.lookup.has(c.puzzleId) && c.due <= day && !s.excluded.has(c.puzzleId));
    if (card) return { ...reviewPick(s, ctx, card)!, slot: 'warmup' };
    if (!packs[theme]) return { kind: 'needPack', theme };
    const got = choose(s, { theme, pack: packs[theme], prof: 'B', band: p.start.band, level: 'B', allowReuse: true }, { ...ctx, now: ctx.now + 30 * 86_400_000 });
    if (got?.reuse)
      return { kind: 'puzzle', puzzle: got.puzzle, theme, phase: p.phase, level: 'B', slot: 'warmup', reuse: true, calcRequired: false, userRating: s.rt[theme] };
  }

  if (due.length && ctx.reviewMs < REVIEW_SHARE * ctx.ceilingMs) {
    const pick = reviewPick(s, ctx, due[0]);
    if (pick) return pick;
  }

  if (s.woodpecker) return woodpecker(s, ctx);
  if (inSimulation(s)) return simulation(s, packs, ctx);
  if (!p) return { kind: 'done', reason: 'empty' };
  return phaseContent(s, packs, ctx);
}

function simulation(s: State, packs: Packs, ctx: SessionCtx): Next {
  const theme = simulationTheme(s, ctx.rng);
  const pack = packs[theme];
  if (!pack) return { kind: 'needPack', theme };
  const level: Level = ctx.rng() < 0.7 ? 'I' : 'D';
  const band = levelBand(level, s.R, s.R, { lo: 0, hi: 0 });
  const got = choose(s, { theme, pack, prof: 'G', band, level, allowReuse: true }, ctx);
  if (!got) return theme === MIX ? { kind: 'done', reason: 'empty' } : simulation(s, packs, { ...ctx, rng: () => 0 });
  return { kind: 'puzzle', ...got, theme, phase: 'simulation', level: 'M', slot: 'mix', calcRequired: false, userRating: s.R };
}

function themeBand(s: State, theme: string, level: Level): Band {
  const p = s.progress!;
  return levelBand(level, s.rt[theme] ?? s.R, s.R, p.start.band);
}

function phaseContent(s: State, packs: Packs, ctx: SessionCtx): Next {
  const p = s.progress!;
  const theme = p.start.theme;
  const th = themeByKey(theme)!;
  const pack = packs[theme];
  if (!pack) return { kind: 'needPack', theme };
  const day = today(ctx);
  const dayDone = s.lastDayCounted === day || dayQuotaMet(p);
  const base = { kind: 'puzzle' as const, theme, phase: p.phase, userRating: s.rt[theme] };
  const calcInImmersion = s.settings.calcInImmersion === true;

  // Consolidação: reteste → erros do tema → tema de pior métrica (§3.1)
  if (p.phase === 'consolidation') {
    if (dayDone) return extraOrDone(s, packs, ctx);
    if (p.count.retest < QUOTA.retest) {
      const reserved = p.start.reservedIds
        .map((id) => ctx.lookup.get(id))
        .find((x): x is Puzzle => !!x && !s.seen.has(x.id) && !s.excluded.has(x.id));
      if (reserved) return { ...base, puzzle: reserved, level: 'B', slot: 'retest', reuse: false, calcRequired: false };
      const got = choose(s, { theme, pack, prof: 'B', band: p.start.band, level: 'B', allowReuse: true }, ctx);
      if (got) return { ...base, ...got, level: 'B', slot: 'retest', calcRequired: false };
    }
    if (p.count.themeError < QUOTA.themeError) {
      const card = [...s.cards.values()]
        .filter((c) => c.theme === theme && ctx.lookup.has(c.puzzleId) && !s.excluded.has(c.puzzleId))
        .filter((c) => !seenThisSession(s, c.puzzleId, ctx))
        .sort((a, b) => a.since - b.since)[0];
      const pick = card && reviewPick(s, ctx, card);
      if (pick) return { ...pick, slot: 'themeError' };
    }
    if (p.count.weak < QUOTA.weak) {
      const weak = p.index === 0 ? theme : (weakestTheme(s) ?? theme);
      const wpack = packs[weak];
      if (!wpack) return { kind: 'needPack', theme: weak };
      const level: Level = p.index === 0 ? 'B' : 'I';
      const band = p.index === 0 ? p.start.band : levelBand('I', s.rt[weak] ?? s.R, s.R, p.start.band);
      const got = choose(s, { theme: weak, pack: wpack, prof: p.index === 0 ? 'B' : 'G', band, level, allowReuse: true }, ctx);
      if (got)
        return { kind: 'puzzle', ...got, theme: weak, phase: p.phase, level, slot: 'weak', calcRequired: false, userRating: s.rt[weak] ?? s.R };
    }
    return { kind: 'done', reason: 'empty' };
  }

  if (dayDone) return extraOrDone(s, packs, ctx);

  // Cota de defesa de 15% nos Blocos 1–3 (§3.1)
  const total = p.served.theme + p.served.defense;
  if (th.block >= 1 && th.block <= 3 && (p.served.defense + 1) * 100 <= 15 * (total + 1)) {
    const dpack = packs[DEFENSE];
    if (!dpack) return { kind: 'needPack', theme: DEFENSE };
    const band = basicBand(s.R, 0);
    const got = choose(s, { theme: DEFENSE, pack: dpack, prof: 'B', band, level: 'B', allowReuse: true }, ctx);
    if (got)
      return { kind: 'puzzle', ...got, theme: DEFENSE, phase: p.phase, level: 'B', slot: 'defense', calcRequired: p.phase === 'deepening', userRating: s.R };
  }

  if (p.phase === 'immersion') {
    const subtype = theme === DOUBLE ? (p.served.theme % 2 ? 'disc' : 'dbl') : undefined;
    const got =
      choose(s, { theme, pack, prof: 'B', band: p.start.band, level: 'B', subtype, allowReuse: false }, ctx) ??
      choose(s, { theme, pack, prof: 'B', band: p.start.band, level: 'B', allowReuse: true }, ctx);
    if (!got) return { kind: 'done', reason: 'empty' };
    return { ...base, ...got, level: 'B', slot: 'quota', calcRequired: calcInImmersion };
  }

  // Aprofundamento: 70% Intermediário, 30% Difícil, perfil G, cálculo obrigatório
  const level: Level = [2, 5, 8].includes(p.served.theme % 10) ? 'D' : 'I';
  const got = choose(s, { theme, pack, prof: 'G', band: themeBand(s, theme, level), level, allowReuse: true }, ctx);
  if (!got) return { kind: 'done', reason: 'empty' };
  return { ...base, ...got, level, slot: 'quota', calcRequired: true };
}

function extraOrDone(s: State, packs: Packs, ctx: SessionCtx): Next {
  const p = s.progress!;
  if (p.phase !== 'immersion') return { kind: 'done', reason: 'quota' };
  if (!ctx.continueExtra) return { kind: 'offerExtra' };
  if ((s.extraByDay.get(today(ctx)) ?? 0) >= QUOTA.extra) return { kind: 'done', reason: 'extraLimit' };
  const theme = p.start.theme;
  const got = choose(s, { theme, pack: packs[theme], prof: 'B', band: p.start.band, level: 'B', allowReuse: false }, ctx);
  if (!got) return { kind: 'done', reason: 'empty' };
  return {
    kind: 'puzzle', ...got, theme, phase: p.phase, level: 'B', slot: 'extra',
    calcRequired: s.settings.calcInImmersion === true, userRating: s.rt[theme],
  };
}

/** Prepara o início do tema: faixa congelada, meta, corte e reteste reservado (§2.4, §4.3). */
export function planThemeStart(
  s: State,
  pack: Puzzle[],
  minB: number,
  cycle: 1 | 2,
  rng: () => number,
) {
  const rt0 = cycle === 2 && s.repeat ? s.repeat.rt0 : Math.round(s.R);
  const band = basicBand(rt0, minB, cycle === 2 ? 100 : 0);
  const pool = (b: Band) =>
    pack.filter((p) => p.prof.includes('B') && inBand(p, b) && !s.seen.has(p.id) && !s.blocked.has(p.id) && !s.excluded.has(p.id));
  let candidates = pool(band);
  for (const wide of widenings('B', band)) {
    if (candidates.length >= 30) break;
    candidates = pool(wide);
  }
  const reserved = shuffle(candidates, rng).slice(0, 30);
  return { rt0, band, reserved, cutMs: cutMsOf(s) };
}

export { woodpeckerDue };

/** Três exemplos-modelo para a apresentação do tema: Básicos curtos e populares, peças variadas. */
export function pickExamples(s: State, pack: Puzzle[], band: Band): Puzzle[] {
  const ok = (p: Puzzle) =>
    p.prof.includes('B') && p.len <= 2 && !s.seen.has(p.id) && !s.blocked.has(p.id) && !s.excluded.has(p.id);
  const lo = band.lo - 200;
  let pool = pack.filter((p) => ok(p) && p.rating >= lo && p.rating <= band.hi);
  if (pool.length < 3) pool = pack.filter(ok);
  pool.sort((a, b) => b.plays - a.plays);
  const out: Puzzle[] = [];
  for (const p of pool) if (out.length < 3 && !out.some((x) => x.v[0] === p.v[0])) out.push(p);
  for (const p of pool) if (out.length < 3 && !out.includes(p)) out.push(p);
  return out;
}
