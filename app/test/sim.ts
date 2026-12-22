// Simulador de calendário para testes: aplica eventos e joga dias inteiros com o seletor real.
import { proposedCut } from '../src/core/advance';
import { THEMES } from '../src/core/curriculum';
import { apply, initialState, woodpeckerDue, type State } from '../src/core/fold';
import { nextAuto } from '../src/core/orchestrate';
import { buildWoodpecker, next, WP_SKIP_BELOW, type Packs, type SessionCtx } from '../src/core/selector';
import type { AppEvent, AttemptPayload, EventBody, Manifest, Puzzle } from '../src/core/types';

export const DAY = 86_400_000;
export const T0 = Date.UTC(2026, 11, 1, 12); // meio-dia UTC

// ---------- simulação de um tema inteiro ----------

let seq = 0;
export const ev = (ts: number, body: EventBody): AppEvent => ({ id: `e${String(seq++).padStart(6, '0')}`, deviceId: 'd', ts, ...body }) as AppEvent;

export function fakePack(theme: string, n: number, from = 400, to = 2800, prof: Puzzle['prof'] = 'BG'): Puzzle[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `${theme}-${i}`,
    fen: '8/8/8/8/8/8/8/8 w - - 0 1',
    moves: 'a1a2 a2a3',
    rating: Math.round(from + ((to - from) * i) / n),
    plays: 1000,
    len: 1,
    prof,
    tags: [theme],
    v: ['N', 'k', ''] as Puzzle['v'],
  }));
}

export const defaultManifest: Manifest = {
  version: 't',
  dbDate: 't',
  themes: Object.fromEntries([...THEMES.map((t) => t.key), 'mix'].map((k) => [k, { file: '', bytes: 0, minB: 400, counts: { B: [], G: [] } }])),
};
export const defaultPacks: Packs = Object.fromEntries([...THEMES.map((t) => t.key), 'mix'].map((k) => [k, fakePack(k, 6000)]));
const defaultLookup = new Map(Object.values(defaultPacks).flat().map((p) => [p.id, p]));

export class Sim {
  events: AppEvent[] = [];
  s: State = initialState();
  now = T0;
  constructor(
    public packs: Packs = defaultPacks,
    public manifest: Manifest = defaultManifest,
    public lookup = defaultLookup,
    public rng: () => number = () => 0.5,
    public ceilingMs = 60 * 60_000,
    /** tamanho do conjunto Woodpecker que o "usuário" escolhe na montagem (0 = não monta) */
    public wpSize = 100,
  ) {}
  push(body: EventBody) {
    const e = ev(this.now, body);
    this.events.push(e);
    this.s = apply(this.s, e);
  }
  auto() {
    for (let i = 0; i < 20; i++) {
      const cut = proposedCut(this.s);
      if (cut) {
        this.push({ type: 'settingSet', payload: { key: 'cutMs', value: cut.value } });
        if (cut.stage === 2) this.push({ type: 'settingSet', payload: { key: 'cutReview', value: true } });
        continue;
      }
      const a = nextAuto(this.s, this.manifest, this.packs, this.rng, 0);
      if (!a) {
        // fim de bloco: o usuário monta o conjunto Woodpecker (tela guiada)
        const block = !this.s.progress && !this.s.woodpecker ? woodpeckerDue(this.s) : null;
        if (block === null || !this.wpSize) return; // wpSize 0: o usuário ainda não montou
        const puzzles = buildWoodpecker(this.s, block, this.packs, this.rng, this.wpSize);
        if ('needPack' in puzzles) throw new Error('pack');
        // como a montagem: com poucos inéditos na faixa (rating baixo), o usuário pula o bloco
        if (puzzles.length < WP_SKIP_BELOW) {
          this.push({ type: 'woodpeckerSkipped', payload: { block, available: puzzles.length } });
          continue;
        }
        this.push({ type: 'woodpeckerCreated', payload: { setId: `wp${block}`, block, puzzles, hoursPerWeek: 3, secPerPuzzle: 90 } });
        continue;
      }
      if (a.kind === 'needPack') throw new Error('pack');
      this.push(a.body);
    }
  }
  ctx(extra: Partial<SessionCtx> = {}): SessionCtx {
    return {
      id: `s${this.now}`, startTs: this.now, now: this.now, tzOffset: 0, ceilingMs: this.ceilingMs,
      reviewMs: 0, warmupMs: 0, reviewOnly: false, warmup: false, continueExtra: false, lookup: this.lookup, rng: this.rng, ...extra,
    };
  }
  /** Joga um dia: resolve tudo o que o seletor oferecer. */
  last: string = '';
  day(
    solve: (pick: { level: string; slot: string; puzzle: Puzzle }, i: number) => { success: boolean; timeMs: number },
    extra = false,
    until?: (s: State) => boolean, // encerra o dia quando a condição vale
  ) {
    const ctx = this.ctx({ continueExtra: extra, continueCycle: extra });
    const picks: string[] = [];
    for (let i = 0; i < 400; i++) {
      this.auto();
      if (until?.(this.s)) break;
      const n = next(this.s, this.packs, { ...ctx, now: this.now });
      this.last = n.kind === 'done' ? n.reason : n.kind;
      if (n.kind !== 'puzzle') break;
      picks.push(`${n.slot}:${n.puzzle.id}`);
      const r = solve(n, i);
      const payload: AttemptPayload = {
        puzzleId: n.puzzle.id, theme: n.theme, phase: n.phase, level: n.level, slot: n.slot, sessionId: ctx.id,
        reuse: n.reuse, calcMode: n.calcRequired, timeMs: r.timeMs, calcMs: 0, success: r.success,
        wrongMoveIdx: r.success ? null : 0, puzzleRating: n.puzzle.rating, len: n.puzzle.len, v: n.puzzle.v,
        userRatingBefore: n.userRating, tzOffset: 0, setId: n.setId, cycle: n.cycle,
      };
      this.now += Math.max(1000, r.timeMs);
      this.push({ type: 'attempt', payload });
      if (n.slot === 'review') ctx.reviewMs += r.timeMs;
    }
    this.auto();
    this.now = T0 + Math.ceil((this.now - T0 + 1) / DAY) * DAY;
    return picks;
  }
}

