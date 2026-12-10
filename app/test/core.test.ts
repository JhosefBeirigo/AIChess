import { describe, expect, it } from 'vitest';
import { decide } from '../src/core/advance';
import { THEMES } from '../src/core/curriculum';
import { apply, fold, initialState, INTERVALS, type State } from '../src/core/fold';
import { nextAuto } from '../src/core/orchestrate';
import { gradeLine, playOpponent, playUser, startGame } from '../src/core/play';
import { bandGoal, basicBand, dayOf, eloUpdate, metric } from '../src/core/rules';
import { next, type Packs, type SessionCtx } from '../src/core/selector';
import type { AppEvent, AttemptPayload, EventBody, Manifest, Puzzle } from '../src/core/types';
import { parseUci } from 'chessops/util';

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 11, 1, 12); // meio-dia UTC

describe('regras', () => {
  it('dia de calendário vira às 04:00 locais', () => {
    const tz = -180; // UTC−3
    const at = (h: number) => Date.UTC(2026, 11, 2, h + 3);
    expect(dayOf(at(3), tz)).toBe(dayOf(at(-2), tz));
    expect(dayOf(at(5), tz)).toBe(dayOf(at(3), tz) + 1);
  });

  it('Elo com piso de 400', () => {
    expect(eloUpdate(1500, 1500, true, 32)).toBe(1516);
    expect(eloUpdate(400, 2000, false, 32)).toBe(400);
  });

  it('métrica exige acerto e rapidez separados', () => {
    const block = Array.from({ length: 30 }, (_, i) => ({ success: i >= 3, timeMs: i < 5 ? 25_000 : 5_000, len: 1 }));
    const m = metric(block, 0.9, 20_000);
    expect(m.correct).toBe(27);
    expect(m.accuracyOk).toBe(true);
    expect(m.fastRate).toBeCloseTo(25 / 27);
    expect(m.passed).toBe(true);
    const slow = metric(block.map((a) => ({ ...a, timeMs: 25_000 })), 0.9, 20_000);
    expect(slow.accuracyOk && !slow.timeOk).toBe(true);
    // 2 lances: corte de 30 s
    expect(metric([{ success: true, timeMs: 25_000, len: 2 }], 0.9, 20_000).timeOk).toBe(true);
  });

  it('faixa Básica com clamp e meta ajustada', () => {
    expect(basicBand(1600, 400)).toEqual({ lo: 1000, hi: 1300 });
    const band = basicBand(900, 800);
    expect(band).toEqual({ lo: 800, hi: 1100 });
    expect(bandGoal(900, band)).toBeLessThan(0.9);
    expect(bandGoal(1600, basicBand(1600, 400))).toBe(0.9);
  });
});

describe('jogada', () => {
  // brancas jogam Cxa8 após o garfo
  const FEN = 'r3k3/pp6/8/3N4/8/8/PP6/4K3 b q - 0 1';
  it('aceita a linha e responde pelo adversário', () => {
    const g = startGame(FEN, 'a7a6 d5c7 e8d7 c7a8');
    expect(playUser(g, parseUci('d5c7')!)).toBe('continue');
    expect(playOpponent(g)).toBeTruthy();
    expect(playUser(g, parseUci('c7a8')!)).toBe('solved');
  });
  it('lance fora da solução é falha', () => {
    const g = startGame(FEN, 'a7a6 d5c7 e8d7 c7a8');
    expect(playUser(g, parseUci('d5b6')!)).toBe('wrong');
  });
  it('qualquer mate é acerto', () => {
    // Re8# é a solução; Ra8# também dá mate
    const g = startGame('6k1/2p2ppp/8/8/8/8/8/R3R1K1 b - - 0 1', 'c7c6 e1e8');
    expect(playUser(g, parseUci('a1a8')!)).toBe('solved');
  });
  it('roque normalizado: e1g1 equivale a e1h1', () => {
    const g = startGame('4k3/8/8/8/8/8/8/4K2R b K - 0 1', 'e8d8 e1h1');
    expect(playUser(g, parseUci('e1g1')!)).toBe('solved');
  });
  it('corrige a linha digitada', () => {
    expect(gradeLine(FEN, 'a7a6 d5c7 e8d7 c7a8', 'Nc7+ Kd7 Nxa8')).toBe('complete');
    expect(gradeLine(FEN, 'a7a6 d5c7 e8d7 c7a8', 'Nc7+')).toBe('partial');
    expect(gradeLine(FEN, 'a7a6 d5c7 e8d7 c7a8', 'Nb6')).toBe('wrong');
  });
});

// ---------- simulação de um tema inteiro ----------

let seq = 0;
const ev = (ts: number, body: EventBody): AppEvent => ({ id: `e${String(seq++).padStart(6, '0')}`, deviceId: 'd', ts, ...body }) as AppEvent;

function fakePack(theme: string, n: number, from = 400, to = 2800, prof: Puzzle['prof'] = 'BG'): Puzzle[] {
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

const manifest: Manifest = {
  version: 't',
  dbDate: 't',
  themes: Object.fromEntries([...THEMES.map((t) => t.key), 'mix'].map((k) => [k, { file: '', bytes: 0, minB: 400, counts: { B: [], G: [] } }])),
};
const packs: Packs = Object.fromEntries([...THEMES.map((t) => t.key), 'mix'].map((k) => [k, fakePack(k, 6000)]));
const lookup = new Map(Object.values(packs).flat().map((p) => [p.id, p]));

class Sim {
  events: AppEvent[] = [];
  s: State = initialState();
  now = T0;
  push(body: EventBody) {
    const e = ev(this.now, body);
    this.events.push(e);
    this.s = apply(this.s, e);
  }
  auto() {
    for (let i = 0; i < 20; i++) {
      const a = nextAuto(this.s, manifest, packs, () => 0.5, 0);
      if (!a) return;
      if (a.kind === 'needPack') throw new Error('pack');
      this.push(a.body);
    }
  }
  ctx(extra: Partial<SessionCtx> = {}): SessionCtx {
    return {
      id: `s${this.now}`, startTs: this.now, now: this.now, tzOffset: 0, ceilingMs: 10 * 3_600_000,
      reviewMs: 0, warmupMs: 0, reviewOnly: false, warmup: false, continueExtra: false, lookup, rng: () => 0.5, ...extra,
    };
  }
  /** Joga um dia: resolve tudo o que o seletor oferecer. */
  day(solve: (pick: { level: string; slot: string }, i: number) => { success: boolean; timeMs: number }, extra = false) {
    const ctx = this.ctx({ continueExtra: extra });
    for (let i = 0; i < 400; i++) {
      this.auto();
      const n = next(this.s, packs, { ...ctx, now: this.now });
      if (n.kind !== 'puzzle') break;
      const r = solve(n, i);
      const payload: AttemptPayload = {
        puzzleId: n.puzzle.id, theme: n.theme, phase: n.phase, level: n.level, slot: n.slot, sessionId: ctx.id,
        reuse: n.reuse, calcMode: n.calcRequired, timeMs: r.timeMs, calcMs: 0, success: r.success,
        wrongMoveIdx: r.success ? null : 0, puzzleRating: n.puzzle.rating, len: n.puzzle.len, v: n.puzzle.v,
        userRatingBefore: n.userRating, tzOffset: 0, setId: n.setId, cycle: n.cycle,
      };
      this.now += 1000;
      this.push({ type: 'attempt', payload });
      if (n.slot === 'review') ctx.reviewMs += r.timeMs;
    }
    this.auto();
    this.now = T0 + Math.ceil((this.now - T0 + 1) / DAY) * DAY;
  }
}

describe('ciclo de tema', () => {
  it('Bloco 0: perfeito avança em 2 dias (avanço antecipado com "continuar")', () => {
    const sim = new Sim();
    sim.push({ type: 'settingSet', payload: { key: 'rating', value: 1500 } });
    sim.auto();
    expect(sim.s.progress?.start.theme).toBe('hangingPiece');
    expect(sim.s.progress?.start.reservedIds).toHaveLength(30);
    sim.day(() => ({ success: true, timeMs: 3000 }), true);
    expect(sim.s.progress?.phase).toBe('consolidation');
    expect(sim.s.progress?.early).toBe(true);
    sim.day(() => ({ success: true, timeMs: 3000 }));
    expect(sim.s.done.hangingPiece).toEqual({ pending: false });
    expect(sim.s.progress?.start.theme).toBe('mateIn1');
  });

  it('falha persistente percorre a escada até "pendente"', () => {
    const sim = new Sim();
    sim.push({ type: 'settingSet', payload: { key: 'rating', value: 1500 } });
    sim.auto();
    const fail = (_: unknown, i: number) => ({ success: i % 5 !== 0, timeMs: 3000 }); // 80%
    const decisions = () => sim.events.filter((e) => e.type === 'phaseDecision').map((e) => (e.payload as { decision: string }).decision);
    for (let d = 0; d < 20 && !sim.s.done.hangingPiece; d++) sim.day(fail);
    expect(decisions()).toEqual([
      'extend', 'extend', 'toConsolidation', 'repeatCycle', 'toConsolidation', 'nextTheme',
    ]);
    expect(sim.s.done.hangingPiece.pending).toBe(true);
    const restart = sim.events.filter((e) => e.type === 'themeStarted')[1].payload as { band: { lo: number } };
    expect(restart.band.lo).toBe(800); // faixa desce 100
  });

  it('Leitner: erro vai para a caixa 1 e sobe com acertos espaçados', () => {
    const sim = new Sim();
    sim.push({ type: 'settingSet', payload: { key: 'rating', value: 1500 } });
    sim.auto();
    sim.day((_, i) => ({ success: i !== 0, timeMs: 3000 }));
    const card = [...sim.s.cards.values()][0];
    expect(card.box).toBe(1);
    expect(card.due).toBe(dayOf(T0, 0) + INTERVALS[0]);
    sim.day(() => ({ success: true, timeMs: 3000 }));
    expect(sim.s.cards.get(card.puzzleId)?.box).toBe(2);
  });

  it('fold é determinístico e independe da ordem de chegada', () => {
    const sim = new Sim();
    sim.push({ type: 'settingSet', payload: { key: 'rating', value: 1500 } });
    sim.auto();
    sim.day(() => ({ success: true, timeMs: 3000 }));
    const a = fold(sim.events);
    const b = fold([...sim.events].reverse());
    expect(b.R).toBe(a.R);
    expect(b.progress?.phase).toBe(a.progress?.phase);
    expect(decide(b)).toEqual(decide(a));
  });
});
