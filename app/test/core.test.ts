import { describe, expect, it } from 'vitest';
import { decide, proposedCut } from '../src/core/advance';
import { THEMES } from '../src/core/curriculum';
import { fold, INTERVALS } from '../src/core/fold';
import { nextAuto } from '../src/core/orchestrate';
import { applyCalculatedLine, gradeLine, playOpponent, playUser, startGame } from '../src/core/play';
import { bandGoal, basicBand, dayOf, eloUpdate, metric } from '../src/core/rules';
import { dueCards, type Packs } from '../src/core/selector';
import type { AppEvent } from '../src/core/types';
import { defaultManifest, ev, fakePack, Sim, T0 } from './sim';
import { parseUci } from 'chessops/util';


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

describe('regressões da revisão', () => {
  it('tema com pacote pequeno não trava: usa reuso e segue o currículo', () => {
    const small: Packs = Object.fromEntries([...THEMES.map((t) => t.key), 'mix'].map((k) => [k, fakePack(k, 120, 800, 1300)]));
    const lk = new Map(Object.values(small).flat().map((p) => [p.id, p]));
    const sim = new Sim(small, defaultManifest, lk);
    sim.push({ type: 'settingSet', payload: { key: 'rating', value: 1500 } });
    sim.auto();
    const ends: string[] = [];
    for (let d = 0; d < 30; d++) {
      sim.day((_, i) => ({ success: i % 4 !== 0, timeMs: 4000 }));
      ends.push(sim.last);
    }
    expect(ends).not.toContain('empty');
    expect(sim.s.themeIndex).toBeGreaterThanOrEqual(2);
  });

  it('"erros do tema" não repete a mesma ficha na sessão', () => {
    const sim = new Sim();
    sim.push({ type: 'settingSet', payload: { key: 'rating', value: 1500 } });
    sim.auto();
    // erra bastante na Imersão para haver fichas do tema
    sim.day((_, i) => ({ success: i % 3 !== 0, timeMs: 3000 }));
    sim.day((_, i) => ({ success: i % 3 !== 0, timeMs: 3000 }));
    let picks: string[] = [];
    for (let d = 0; d < 6 && !picks.some((x) => x.startsWith('themeError')); d++) {
      picks = sim.day(() => ({ success: true, timeMs: 3000 }));
    }
    const errs = picks.filter((x) => x.startsWith('themeError'));
    expect(errs.length).toBeGreaterThan(0);
    expect(new Set(errs).size).toBe(errs.length);
  });

  it('Woodpecker tem exatamente 80 puzzles e no máximo 8 ciclos', () => {
    const sim = new Sim();
    sim.push({ type: 'settingSet', payload: { key: 'rating', value: 1500 } });
    sim.auto();
    // acerta tudo nos temas; no Woodpecker acerta só 50% (nunca atinge o critério)
    const solve = (pick: { level: string }, i: number) => ({ success: pick.level !== 'W' || i % 2 === 0, timeMs: 3000 });
    for (let d = 0; d < 40 && !sim.s.woodpecker; d++) sim.day(solve, true);
    expect(sim.s.woodpecker?.puzzles).toHaveLength(80);
    expect(new Set(sim.s.woodpecker!.puzzles.map((p) => p.id)).size).toBe(80);
    for (let d = 0; d < 12 && sim.s.woodpecker; d++) sim.day(solve);
    expect(sim.s.woodpecker).toBeNull();
    expect(sim.s.blocksDone.has(1)).toBe(true);
    const cycles = sim.events.filter((e) => e.type === 'woodpeckerCycleDone');
    expect(cycles).toHaveLength(8);
  });

  it('proposta de corte segura o início do tema 3 até a resposta', () => {
    const sim = new Sim();
    sim.push({ type: 'settingSet', payload: { key: 'rating', value: 1500 } });
    const orig = sim.auto.bind(sim);
    // sem responder a proposta: o fork não pode começar
    sim.auto = () => {
      for (let i = 0; i < 20; i++) {
        const a = nextAuto(sim.s, sim.manifest, sim.packs, sim.rng, 0);
        if (!a || a.kind === 'needPack') return;
        sim.push(a.body);
      }
    };
    for (let d = 0; d < 30 && !sim.s.done.mateIn1; d++) sim.day(() => ({ success: true, timeMs: 25_000 }), true);
    expect(sim.s.done.mateIn1).toBeTruthy();
    expect(proposedCut(sim.s)?.stage).toBe(1);
    expect(sim.s.progress).toBeNull();
    sim.auto = orig;
    sim.auto();
    expect(sim.s.progress?.start.theme).toBe('fork');
    expect(sim.s.progress?.start.cutMs).toBe(25_000);
  });

  it('fold ignora evento malformado em vez de quebrar', () => {
    const bad = { id: 'x', deviceId: 'd', ts: 1, type: 'phaseDecision', payload: null } as unknown as AppEvent;
    const good = ev(2, { type: 'settingSet', payload: { key: 'rating', value: 1300 } });
    expect(fold([bad, good]).R).toBe(1300);
  });

  it('exclusão de puzzle pode ser desfeita e o card de revisão volta', () => {
    const att = ev(T0, {
      type: 'attempt',
      payload: {
        puzzleId: 'p1', theme: 'fork', phase: 'immersion', level: 'B', slot: 'quota', sessionId: 's', reuse: false, calcMode: false,
        timeMs: 5000, calcMs: 0, success: false, wrongMoveIdx: 0, puzzleRating: 1200, len: 1, v: ['N', 'c', 'x'],
        userRatingBefore: 1200, tzOffset: 0,
      },
    } as never);
    const ex = ev(T0 + 1, { type: 'puzzleExcluded', payload: { puzzleId: 'p1', reason: 'tema não corresponde' } });
    const undo = ev(T0 + 2, { type: 'puzzleExcluded', payload: { puzzleId: 'p1', reason: 'tema não corresponde', undo: true } });
    expect(fold([att]).cards.has('p1')).toBe(true);
    expect(fold([att, ex]).excluded.has('p1')).toBe(true);
    const s = fold([att, ex, undo]);
    expect(s.excluded.has('p1')).toBe(false);
    expect(s.cards.has('p1')).toBe(true);
  });

  it('acerto com dica não mexe no rating e o puzzle volta para revisão', () => {
    const base = ev(T0 - 1, { type: 'settingSet', payload: { key: 'rating', value: 1500 } });
    const att = ev(T0, {
      type: 'attempt',
      payload: {
        puzzleId: 'p3', theme: 'fork', phase: 'immersion', level: 'B', slot: 'quota', sessionId: 's', reuse: false, calcMode: false,
        timeMs: 5000, calcMs: 0, success: true, hint: true, wrongMoveIdx: null, puzzleRating: 1500, len: 1, v: ['N', 'c', 'x'],
        userRatingBefore: 1500, tzOffset: 0,
      },
    } as never);
    const s = fold([base, att]);
    expect(s.R).toBe(1500);
    expect(s.rated).toBe(0);
    expect(s.cards.get('p3')?.box).toBe(1);
    expect(s.seen.get('p3')?.lastCorrectTs).toBe(0);
  });

  it('card guardado de puzzle excluído não aparece nas revisões', () => {
    const att = ev(T0, {
      type: 'attempt',
      payload: {
        puzzleId: 'p2', theme: 'fork', phase: 'immersion', level: 'B', slot: 'quota', sessionId: 's', reuse: false, calcMode: false,
        timeMs: 5000, calcMs: 0, success: false, wrongMoveIdx: 0, puzzleRating: 1200, len: 1, v: ['N', 'c', 'x'],
        userRatingBefore: 1200, tzOffset: 0,
      },
    } as never);
    const ex = ev(T0 + 1, { type: 'puzzleExcluded', payload: { puzzleId: 'p2', reason: 'tema não corresponde' } });
    const later = dayOf(T0, 0) + 30;
    expect(dueCards(fold([att]), later).map((c) => c.puzzleId)).toContain('p2');
    expect(dueCards(fold([att, ex]), later)).toHaveLength(0);
  });
});

describe('modo cálculo no tabuleiro', () => {
  const FEN = 'r3k3/pp6/8/3N4/8/8/PP6/4K3 b q - 0 1';
  const MOVES = 'a7a6 d5c7 e8d7 c7a8';
  const line = (...ucis: string[]) => ucis.map((u) => parseUci(u)!);

  it('linha certa resolve o puzzle (completo)', () => {
    const g = startGame(FEN, MOVES);
    expect(applyCalculatedLine(g, line('d5c7', 'e8d7', 'c7a8'))).toMatchObject({ outcome: 'solved', grade: 'complete' });
  });
  it('lance próprio errado é falha', () => {
    const g = startGame(FEN, MOVES);
    expect(applyCalculatedLine(g, line('d5b6'))).toMatchObject({ outcome: 'wrong', grade: 'wrong' });
  });
  it('defesa prevista diferente não reprova: joga a principal e segue ao vivo', () => {
    const g = startGame(FEN, MOVES);
    const r = applyCalculatedLine(g, line('d5c7', 'e8f8', 'c7a8'));
    expect(r).toMatchObject({ outcome: 'continue', grade: 'partial', miss: { predicted: 'Kf8', actual: 'Kd7' } });
    // agora é a vez do jogador, na posição da defesa principal
    expect(g.pos.turn).toBe(g.player);
    expect(playUser(g, parseUci('c7a8')!)).toBe('solved');
  });
  it('linha incompleta: responde pelo adversário e segue ao vivo', () => {
    const g = startGame(FEN, MOVES);
    expect(applyCalculatedLine(g, line('d5c7'))).toMatchObject({ outcome: 'continue', grade: 'partial' });
    expect(g.pos.turn).toBe(g.player);
  });
});
