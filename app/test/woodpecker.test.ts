// Woodpecker (§3.8): conjunto fixo, 7 ciclos com prazo decrescente, folga entre ciclos,
// montagem na faixa certa, aviso do ciclo 1, registro, e o recomeço do programa (versão 2).
import { describe, expect, it } from 'vitest';
import { THEMES } from '../src/core/curriculum';
import {
  activeEvents, fold, hadOldProgress, initialState, legacyCount, needsReset, pendingIntro, PROGRAM_VERSION, resetTs,
  type CycleResult, type Woodpecker,
} from '../src/core/fold';
import { nextAuto } from '../src/core/orchestrate';
import { buildWoodpecker, next, woodpeckerAvailable } from '../src/core/selector';
import type { AppEvent, Puzzle } from '../src/core/types';
import {
  clampSize, CYCLE_DAYS, cycle1OutOfRange, cycle1Projection, cycle1Warning, cycleMinutes, cycleOrder, cyclePlan,
  estimateSecPerPuzzle, forgotten, PENALTY_MS, suggestSize, woodpeckerFinished,
} from '../src/core/woodpecker';
import { defaultPacks, fakePack, Sim } from './sim';

type Solve = (pick: { level: string }, i: number) => { success: boolean; timeMs: number };
const perfect: Solve = () => ({ success: true, timeMs: 3000 });
const block1 = THEMES.filter((t) => t.block === 1);

/** Simulação até o fim do Bloco 1 (temas resolvidos sem erro); `size` 0 = o usuário não monta. */
function toBlockEnd(size = 100) {
  const sim = new Sim(undefined, undefined, undefined, undefined, undefined, size);
  sim.push({ type: 'settingSet', payload: { key: 'rating', value: 1500 } });
  sim.auto();
  const ready = (s: Sim['s']) => !!s.woodpecker || pendingIntro(s) === 'woodpecker-1';
  for (let d = 0; d < 60 && !ready(sim.s); d++) sim.day(perfect, true, ready);
  return sim;
}

function toWoodpecker(size = 100) {
  const sim = toBlockEnd(size);
  expect(sim.s.woodpecker).not.toBeNull();
  return sim;
}

const wpPicks = (picks: string[]) => picks.filter((p) => p.startsWith('woodpecker:')).length;

/** Conjunto sintético: `cur` = [dia, acerto] dos primeiros puzzles do ciclo em andamento. */
function mk(n: number, cycles: CycleResult[], cur: [number, boolean][] = [], rating?: (i: number) => number): Woodpecker {
  const puzzles = fakePack('fork', n).map((p, i) => (rating ? { ...p, rating: rating(i) } : p));
  return {
    setId: 's', block: 1, puzzles, hoursPerWeek: 3, secPerPuzzle: 90, cycles,
    current: new Map(cur.map(([day, ok], i) => [puzzles[i].id, { success: ok, timeMs: 1000, sessionId: 'x', day }])),
  };
}
const C = (correct: number, startDay: number, endDay: number, missed: string[] = []): CycleResult =>
  ({ totalMs: 1, rawMs: 1, correct, missed, startDay, endDay });
const sixCycles = Array.from({ length: 6 }, (_, i) => C(50, i * 3, i * 3 + 1));

describe('Woodpecker: fluxo completo', () => {
  it('conjunto do tamanho escolhido, em ordem de livro; ciclos seguintes embaralhados e estáveis', () => {
    const w = toWoodpecker(100).s.woodpecker!;
    expect(w.block).toBe(1);
    expect(w.puzzles).toHaveLength(100);
    expect(new Set(w.puzzles.map((p) => p.id)).size).toBe(100);
    // tema a tema, na ordem do currículo, do mais fácil ao mais difícil dentro do tema
    const idx = w.puzzles.map((p) => THEMES.findIndex((t) => t.key === p.theme));
    expect(idx).toEqual([...idx].sort((a, b) => a - b));
    expect(new Set(idx).size).toBe(block1.length);
    for (let i = 1; i < w.puzzles.length; i++)
      if (idx[i] === idx[i - 1]) expect(w.puzzles[i].rating).toBeGreaterThanOrEqual(w.puzzles[i - 1].rating);
    const c1 = cycleOrder(w, 1).map((p) => p.id);
    const c2 = cycleOrder(w, 2).map((p) => p.id);
    expect(c1).toEqual(w.puzzles.map((p) => p.id));
    expect(c2).not.toEqual(c1);
    expect([...c2].sort()).toEqual([...c1].sort());
    expect(cycleOrder(w, 2).map((p) => p.id)).toEqual(c2); // mesma ordem depois de recarregar
    expect(cycleOrder(w, 3).map((p) => p.id)).not.toEqual(c2);
  });

  it('meta do dia, cálculo só no ciclo 1, folga entre ciclos e no máximo 7 ciclos', () => {
    const sim = toWoodpecker(100);
    // acerta só metade: nunca atinge a maestria, então vai até o 7º ciclo
    const half: Solve = (pick, i) => ({ success: pick.level !== 'W' || i % 2 === 0, timeMs: 3000 });
    expect(next(sim.s, sim.packs, sim.ctx())).toMatchObject({ kind: 'puzzle', slot: 'woodpecker', cycle: 1, calcRequired: true });
    // dia 1 do ciclo 1: meta = 100 / 28 → 4 puzzles, depois oferece continuar
    const dayStart = sim.now;
    expect(wpPicks(sim.day(half))).toBe(Math.ceil(100 / CYCLE_DAYS[0]));
    expect(sim.last).toBe('offerExtra');
    // ainda no mesmo dia: "continuar" de um tema não vale para o ciclo; só o aceite do ciclo libera
    const later = dayStart + 3_600_000;
    expect(next(sim.s, sim.packs, sim.ctx({ now: later, continueExtra: true }))).toEqual({ kind: 'offerExtra' });
    expect(next(sim.s, sim.packs, sim.ctx({ now: later, continueCycle: true }))).toMatchObject({ kind: 'puzzle', slot: 'woodpecker' });
    sim.day(half, true); // adianta: termina o ciclo 1
    expect(sim.s.woodpecker!.cycles).toHaveLength(1);
    expect(wpPicks(sim.day(half, true))).toBe(0); // dia seguinte ao fim do ciclo: folga
    expect(sim.last).toBe('woodpeckerRest');
    expect(next(sim.s, sim.packs, sim.ctx())).toMatchObject({ kind: 'puzzle', cycle: 2, calcRequired: false });
    for (let d = 0; d < 30 && sim.s.woodpecker; d++) sim.day(half, true);
    expect(sim.s.woodpecker).toBeNull();
    expect(sim.s.blocksDone.has(1)).toBe(true);
    expect(sim.events.filter((e) => e.type === 'woodpeckerCycleDone')).toHaveLength(7);
    expect(sim.s.woodpeckerDone[0].cycles).toHaveLength(7);
    expect(sim.s.progress?.start.theme).toBe(THEMES.find((t) => t.block === 2)!.key); // o currículo segue
  });

  it('no ritmo da meta, sem adiantar, um conjunto de 500 leva os 65 dias do cronograma', () => {
    const sim = toWoodpecker(500);
    sim.ceilingMs = 10 * 60 * 60_000;
    let days = 0;
    for (; days < 100 && sim.s.woodpecker; days++) sim.day((pk, i) => ({ success: pk.level !== 'W' || i % 2 === 0, timeMs: 3000 }));
    expect(sim.s.woodpecker).toBeNull();
    // 59 dias de prazo + 6 folgas = 65 (o último dia do ciclo 7 fica em 2 dias no simulador, limitado a 400 por dia)
    expect(days).toBeGreaterThanOrEqual(64);
    expect(days).toBeLessThanOrEqual(67);
  });

  it('o conjunto inteiro num único dia, com 85% ou mais, encerra o método (a partir do ciclo 2)', () => {
    const sim = toWoodpecker(100);
    sim.day(perfect, true); // ciclo 1 num dia: ainda não encerra (é preciso repetir)
    expect(sim.s.woodpecker!.cycles).toHaveLength(1);
    sim.day(perfect, true); // folga
    sim.day(perfect, true); // ciclo 2 num dia, 100%
    expect(sim.s.woodpecker).toBeNull();
    expect(sim.s.woodpeckerDone[0].cycles).toHaveLength(2);
  });

  it('fim de ciclo grava dias, tempo de relógio, penalidade e os ids errados; repetir o evento não cria ciclo', () => {
    const sim = toWoodpecker(100);
    const solve: Solve = (pk, i) => ({ success: pk.level !== 'W' || i % 10 !== 0, timeMs: 3000 });
    sim.day(solve);
    sim.day(solve);
    sim.day(solve, true);
    const done = sim.events.filter((e) => e.type === 'woodpeckerCycleDone');
    expect(done).toHaveLength(1);
    const p = (done[0] as Extract<AppEvent, { type: 'woodpeckerCycleDone' }>).payload;
    expect(p.endDay - p.startDay).toBe(2);
    expect(p.missed).toHaveLength(100 - p.correct);
    expect(p.missed.length).toBeGreaterThan(0);
    expect(p.rawMs).toBe(100 * 3000);
    expect(p.totalMs).toBe(p.rawMs + p.missed.length * PENALTY_MS);
    expect(sim.s.woodpecker!.cycles[0]).toMatchObject({ correct: p.correct, missed: p.missed, rawMs: p.rawMs });
    sim.push({ type: 'woodpeckerCycleDone', payload: { ...p } }); // o mesmo evento vindo de outro aparelho
    expect(sim.s.woodpecker!.cycles).toHaveLength(1);
  });

  it('fim de bloco sem conjunto: o currículo espera a montagem, mesmo depois de "Depois"', () => {
    const sim = toBlockEnd(0);
    expect(sim.s.woodpecker).toBeNull();
    expect(pendingIntro(sim.s)).toBe('woodpecker-1');
    expect(nextAuto(sim.s, sim.manifest, sim.packs, sim.rng, 0)).toBeNull();
    const packs = { ...defaultPacks };
    delete packs[block1[0].key];
    expect(nextAuto(sim.s, sim.manifest, packs, sim.rng, 0)).toEqual({ kind: 'needPack', theme: block1[0].key });
    sim.push({ type: 'introSeen', payload: { key: 'woodpecker-1', exampleIds: [] } });
    expect(pendingIntro(sim.s)).toBe('woodpecker-1');
    expect(sim.s.progress).toBeNull();
  });
});

describe('fim do método', () => {
  it('num único dia a partir do ciclo 2 com pelo menos 85%, ou no 7º ciclo', () => {
    expect(woodpeckerFinished(mk(100, [C(50, 0, 27), C(85, 29, 29)]))).toBe(true);
    expect(woodpeckerFinished(mk(100, [C(50, 0, 27), C(84, 29, 29)]))).toBe(false);
    expect(woodpeckerFinished(mk(100, [C(50, 0, 27), C(100, 29, 30)]))).toBe(false); // dois dias
    expect(woodpeckerFinished(mk(100, [C(100, 0, 0)]))).toBe(false); // ciclo 1 não encerra
    expect(woodpeckerFinished(mk(100, sixCycles))).toBe(false);
    expect(woodpeckerFinished(mk(100, [...sixCycles, C(0, 20, 21)]))).toBe(true); // 7 ciclos, mesmo com 0%
  });
});

describe('cyclePlan', () => {
  it('meta = o que falta dividido pelos dias que restam no prazo; feitos hoje não reduzem a meta', () => {
    const w = mk(100, [], Array.from({ length: 40 }, (_, i) => [100 + Math.floor(i / 10), true]));
    // começou no dia 100; hoje é o 104 (5º dia), 40 feitos antes de hoje: 60 / (28 − 4) → 3
    expect(cyclePlan(w, 104)).toMatchObject({ cycle: 1, dayOfCycle: 5, doneToday: 0, dailyGoal: 3, late: false });
    const today = mk(100, [], [...Array.from({ length: 20 }, () => [10, true] as [number, boolean]), ...Array.from({ length: 3 }, () => [11, true] as [number, boolean])]);
    expect(cyclePlan(today, 11)).toMatchObject({ doneToday: 3, dailyGoal: 3 }); // 80 / 27 → 3
  });

  it('ciclo não começado: meta pelo ritmo do prazo, sem dia de início', () => {
    expect(cyclePlan(mk(100, []), 50)).toMatchObject({ startDay: null, dailyGoal: 4, dayOfCycle: 1, late: false, remaining: 100, targetMs: null });
  });

  it('atrasado: a meta volta ao ritmo do prazo; no prazo, nunca passa do dobro do ritmo', () => {
    const half = mk(100, [], Array.from({ length: 50 }, () => [10, true]));
    expect(cyclePlan(half, 37)).toMatchObject({ dayOfCycle: 28, late: false, dailyGoal: 8 }); // último dia: 2 × 4, não 50
    expect(cyclePlan(half, 38)).toMatchObject({ late: true, dailyGoal: 4 });
    expect(cyclePlan(half, 130)).toMatchObject({ late: true, dailyGoal: 4 });
    const c2 = mk(100, [C(50, 0, 27)], Array.from({ length: 10 }, () => [30, true]));
    expect(cyclePlan(c2, 44)).toMatchObject({ late: true, dailyGoal: 8 }); // 100 / 14
    expect(cyclePlan(mk(100, sixCycles), 18)).toMatchObject({ cycle: 7, targetDays: 1, dailyGoal: 100 }); // ciclo 7: tudo
  });

  it('"hoje" antes do início (fuso mudou para oeste) não dá dia 0 nem prazo maior', () => {
    const w = mk(100, [], [[50, true]]);
    expect(cyclePlan(w, 49)).toMatchObject({ dayOfCycle: 1, late: false });
    expect(cyclePlan(w, 49).dailyGoal).toBeLessThanOrEqual(8);
  });

  it('folga: o dia do fim e o seguinte; depois disso, sem folga', () => {
    const rest = mk(100, [C(90, 100, 110)]);
    expect(cyclePlan(rest, 110).restUntil).toBe(112);
    expect(cyclePlan(rest, 111).restUntil).toBe(112);
    expect(cyclePlan(rest, 112)).toMatchObject({ restUntil: null, cycle: 2, targetDays: 14, dailyGoal: 8 });
    expect(cyclePlan(rest, 200).restUntil).toBeNull();
  });

  it('tempo com 30 s por erro e meta de metade do ciclo anterior', () => {
    const w = mk(100, [{ ...C(50, 0, 27), totalMs: 1000 }], [[30, true], [30, false]]);
    expect(cyclePlan(w, 30)).toMatchObject({ targetMs: 500, accuracy: 0.5, elapsedMs: 2000 + PENALTY_MS });
  });
});

describe('aviso do ciclo 1 (65–85%)', () => {
  const R = 1500;
  const flat = () => R - 200; // acerto esperado ≈ 76% em todos
  const res = (n: number, ok: number): [number, boolean][] => Array.from({ length: n }, (_, i) => [0, i < ok]);

  it('avalia só depois de 30 tentativas e só no ciclo 1', () => {
    expect(cycle1Warning(mk(100, [], res(29, 0), flat), R)).toBeNull();
    expect(cycle1Warning(mk(100, [], res(30, 15), flat), R)).toBe('hard');
    expect(cycle1Warning(mk(100, [], res(30, 29), flat), R)).toBe('easy');
    expect(cycle1Warning(mk(100, [], res(30, 23), flat), R)).toBeNull();
    expect(cycle1Warning(mk(100, [C(1, 0, 0)], res(30, 0), flat), R)).toBeNull();
  });

  it('desconta que o ciclo começa pelos puzzles mais fáceis', () => {
    // 30 primeiros em R−400 (≈ 91% esperado), o resto em R−150 (≈ 70%): 27/30 no começo é o normal
    const rating = (i: number) => (i < 30 ? R - 400 : R - 150);
    const w = mk(100, [], res(30, 27), rating);
    expect(27 / 30).toBeGreaterThan(0.85); // o acerto bruto dispararia "fácil"
    expect(cycle1Projection(w, R)!).toBeLessThan(0.85);
    expect(cycle1Warning(w, R)).toBeNull();
    // e acertar só 60% dos fáceis projeta um conjunto difícil
    expect(cycle1Warning(mk(100, [], res(30, 18), rating), R)).toBe('hard');
  });

  it('não avisa pelo acaso: perto da faixa, só com amostra suficiente', () => {
    // 18/30 = 60%: abaixo de 65%, mas dentro do que o acaso explica com 30 tentativas
    expect(cycle1Warning(mk(100, [], res(30, 18), flat), R)).toBeNull();
    // com 90 tentativas a margem cai para ±7,7 pontos: 55,6% já é sinal (60% ainda não)
    expect(cycle1Warning(mk(100, [], res(90, 54), flat), R)).toBeNull();
    expect(cycle1Warning(mk(100, [], res(90, 50), flat), R)).toBe('hard');
    // 27/30 = 90%: acima de 85%, ainda dentro da margem
    expect(cycle1Warning(mk(100, [], res(30, 27), flat), R)).toBeNull();
  });

  it('marca no registro o ciclo 1 que fechou fora da faixa', () => {
    expect(cycle1OutOfRange(60, 100)).toBe(true);
    expect(cycle1OutOfRange(75, 100)).toBe(false);
    expect(cycle1OutOfRange(90, 100)).toBe(true);
  });
});

describe('registro: esquecidos', () => {
  it('acertados no ciclo anterior e errados neste; nulo no ciclo 1', () => {
    expect(forgotten(undefined, ['a'])).toBeNull();
    expect(forgotten({ missed: ['a', 'b'] }, ['b', 'c', 'd'])).toBe(2); // c e d; b já estava errado
    expect(forgotten({ missed: [] }, [])).toBe(0);
  });
});

describe('montagem do conjunto', () => {
  const state = (R = 1500) => {
    const s = initialState();
    s.R = R;
    return s;
  };

  it('cotas iguais por tema com peso dobrado para pendentes, sem repetidos, na faixa só para baixo', () => {
    const s = state();
    s.done[block1[0].key] = { pending: true } as (typeof s.done)[string];
    const out = buildWoodpecker(s, 1, defaultPacks, () => 0.3, 300) as Puzzle[];
    expect(out).toHaveLength(300);
    expect(new Set(out.map((p) => p.id)).size).toBe(300);
    const counts = block1.map((t) => out.filter((p) => p.theme === t.key).length);
    const unit = 300 / (block1.length + 1);
    expect(Math.abs(counts[0] - 2 * unit)).toBeLessThanOrEqual(1);
    for (const c of counts.slice(1)) expect(Math.abs(c - unit)).toBeLessThanOrEqual(1);
    // nunca acima de R−100 (acerto esperado ≥ 64%) nem abaixo de R−400
    for (const p of out) {
      expect(p.rating).toBeLessThanOrEqual(1400);
      expect(p.rating).toBeGreaterThanOrEqual(1100);
    }
  });

  it('exclui vistos; tema sem inéditos é completado pelos outros; pede o pacote ausente', () => {
    const s = state();
    const pack = defaultPacks[block1[0].key];
    pack.slice(0, 3000).forEach((p) => s.seen.set(p.id, { lastTs: 0, lastCorrectTs: 0 }));
    expect((buildWoodpecker(s, 1, defaultPacks, () => 0.3, 200) as Puzzle[]).some((p) => s.seen.has(p.id))).toBe(false);
    const few = { ...defaultPacks, [block1[0].key]: fakePack(block1[0].key, 5) };
    expect(buildWoodpecker(state(), 1, few, () => 0.3, 200)).toHaveLength(200);
    const missing = { ...defaultPacks };
    delete missing[block1[1].key];
    expect(buildWoodpecker(state(), 1, missing, () => 0.3, 100)).toEqual({ needPack: block1[1].key });
  });

  it('nunca acima da faixa: com poucos inéditos nela, o conjunto fica menor', () => {
    // só 4 puzzles por tema na faixa (1100–1400) e muitos entre 1410 e 1500
    const packs = { ...defaultPacks, ...Object.fromEntries(block1.map((t) => [t.key, [...fakePack(t.key, 4, 1150, 1390), ...fakePack(`${t.key}x`, 200, 1410, 1500)]])) };
    const s = state();
    expect(woodpeckerAvailable(s, 1, packs)).toBe(4 * block1.length);
    const out = buildWoodpecker(s, 1, packs, () => 0.3, 1000) as Puzzle[];
    expect(out).toHaveLength(4 * block1.length);
    expect(out.every((p) => p.rating <= 1400)).toBe(true);
    // nada na faixa: conjunto vazio (a montagem oferece pular o bloco)
    const none = { ...defaultPacks, ...Object.fromEntries(block1.map((t) => [t.key, fakePack(t.key, 300, 1450, 2000)])) };
    expect(woodpeckerAvailable(s, 1, none)).toBe(0);
    expect(buildWoodpecker(s, 1, none, () => 0.3, 100)).toEqual([]);
  });

  it('bloco sem inéditos suficientes: pular o Woodpecker segue o currículo', () => {
    const sim = toBlockEnd(0);
    expect(pendingIntro(sim.s)).toBe('woodpecker-1');
    sim.push({ type: 'woodpeckerSkipped', payload: { block: 2, available: 3 } }); // bloco que não está esperando: ignorado
    expect(sim.s.blocksDone.has(2)).toBe(false);
    sim.push({ type: 'woodpeckerSkipped', payload: { block: 1, available: 3 } });
    expect(sim.s.blocksDone.has(1)).toBe(true);
    expect(sim.s.woodpeckerDone).toHaveLength(0);
    expect(pendingIntro(sim.s)).not.toBe('woodpecker-1');
    sim.auto();
    expect(sim.s.progress?.start.theme).toBe(THEMES.find((t) => t.block === 2)!.key);
  });

  it('conta cada puzzle uma vez, mesmo quando está no pacote de dois temas', () => {
    const shared = fakePack('shared', 50, 1150, 1390);
    const packs = { ...defaultPacks, ...Object.fromEntries(block1.map((t) => [t.key, shared])) };
    expect(woodpeckerAvailable(state(), 1, packs)).toBe(50);
    expect(buildWoodpecker(state(), 1, packs, () => 0.3, 50)).toHaveLength(50);
  });
});

describe('tamanho sugerido', () => {
  it('cabe nas horas no ciclo 1 e em 1,5× a média diária nos ciclos curtos', () => {
    // 90 s por puzzle: 2 h → 300, 3 h → 450, 5 h → 750, 7 h e 10 h → 1000 (o ciclo 6 limita)
    expect([2, 3, 5, 7, 10].map((h) => suggestSize(h, 90, 5000))).toEqual([300, 450, 750, 1000, 1000]);
    expect(suggestSize(1, 300, 1000)).toBe(100); // piso
    expect(suggestSize(5, 90, 180)).toBe(180); // limitado pelos inéditos
    expect(suggestSize(3, 90, 0)).toBe(0);
    expect(clampSize(10, 60)).toBe(60);
    expect(clampSize(5000, 300)).toBe(300);
    for (const h of [2, 3, 5, 7, 10]) for (const sec of [30, 45, 90, 150, 300]) {
      const n = suggestSize(h, sec, 5000);
      expect(n % 25).toBe(0);
      expect(n).toBeGreaterThanOrEqual(100);
      expect(n).toBeLessThanOrEqual(1000);
      // nenhum ciclo de 1 a 6 passa de 1,5× a média diária (salvo o piso de 100)
      if (n > 100) expect(Math.max(...cycleMinutes(n, sec).slice(0, 6))).toBeLessThanOrEqual((h * 60 * 1.5) / 7 + 1e-9);
    }
  });

  it('tempo por puzzle e minutos por dia', () => {
    expect(estimateSecPerPuzzle([])).toBe(90);
    expect(estimateSecPerPuzzle(Array.from({ length: 11 }, (_, i) => ({ level: 'I' as const, timeMs: (40 + i) * 1000 })))).toBe(45);
    // 280 puzzles a 90 s: 15 min/dia nos ciclos 1–3; depois o piso de 10 s faz a carga subir
    expect(cycleMinutes(280, 90).map(Math.round)).toEqual([15, 15, 15, 13, 16, 23, 47]);
  });
});

describe('recomeço do programa', () => {
  const e = (id: string, deviceId: string, ts: number, type = 'settingSet', version = PROGRAM_VERSION): AppEvent =>
    ({ id, deviceId, ts, type, payload: type === 'programReset' ? { version } : { key: 'rating', value: 1500 } }) as AppEvent;

  it('ignora o que veio antes do recomeço e os aparelhos que ainda não abriram a versão nova', () => {
    const events = [
      e('a1', 'A', 1), e('a2', 'A', 5, 'programReset'), e('a3', 'A', 6),
      e('b1', 'B', 7), // B ainda no programa antigo, mesmo depois do recomeço de A
      e('c1', 'C', 2), e('c2', 'C', 8, 'programReset'), e('c3', 'C', 9),
    ];
    expect(activeEvents(events).map((x) => x.id)).toEqual(['a2', 'a3', 'c2', 'c3']);
  });

  it('casos de borda: versão antiga, payload sem versão, dois recomeços, mesmo ts', () => {
    expect(activeEvents([e('a', 'A', 1, 'programReset', 1), e('b', 'A', 2)])).toEqual([]);
    expect(activeEvents([{ id: 'x', deviceId: 'A', ts: 1, type: 'programReset', payload: {} } as AppEvent, e('b', 'A', 2)])).toEqual([]);
    expect(activeEvents([e('r1', 'A', 5, 'programReset'), e('m', 'A', 6), e('r2', 'A', 7, 'programReset'), e('n', 'A', 8)]).map((x) => x.id))
      .toEqual(['r1', 'm', 'r2', 'n']);
    expect(activeEvents([e('a', 'A', 5), e('r', 'A', 5, 'programReset')]).map((x) => x.id)).toEqual(['a', 'r']);
  });

  it('primeira abertura: grava uma vez, com ts depois de todos os eventos locais (relógio atrasado)', () => {
    const old = [e('a', 'A', 1000), e('b', 'B', 5000)];
    expect(needsReset(old, 'A')).toBe(true);
    expect(hadOldProgress(old)).toBe(true);
    const ts = resetTs(old, 10); // relógio do aparelho em 10, eventos até 5000
    expect(ts).toBe(5001);
    const after = [...old, e('r', 'A', ts, 'programReset')];
    expect(needsReset(after, 'A')).toBe(false); // segunda abertura não grava de novo
    expect(needsReset(after, 'B')).toBe(true); // cada aparelho grava o seu
    expect(activeEvents(after).map((x) => x.id)).toEqual(['r']);
    // instalação nova: grava, mas não há o que avisar
    expect(needsReset([], 'A')).toBe(true);
    expect(hadOldProgress([])).toBe(false);
    // log grande (sem estourar a pilha com spread)
    const big = Array.from({ length: 200_000 }, (_, i) => e(`x${i}`, 'A', i));
    expect(resetTs(big, 0)).toBe(200_000);
  });

  it('evento antigo que volta pela sincronização não muda o estado', () => {
    const mine = [e('r', 'A', 100, 'programReset'), { ...e('s', 'A', 101), payload: { key: 'rating', value: 1500 } } as AppEvent];
    const ghost = { ...e('g', 'B', 200), payload: { key: 'rating', value: 800 } } as AppEvent; // aparelho B, programa antigo
    expect(fold(activeEvents([...mine, ghost])).R).toBe(fold(activeEvents(mine)).R);
  });

  it('importar backup: conta o que é do programa antigo', () => {
    const local = [e('r', 'A', 100, 'programReset'), e('m', 'A', 101)];
    const backupV1 = [e('o1', 'A', 10), e('o2', 'A', 20)];
    expect(legacyCount(backupV1, activeEvents([...local, ...backupV1]))).toBe(2);
    const mixed = [...backupV1, e('n', 'A', 150)];
    expect(legacyCount(mixed, activeEvents([...local, ...mixed]))).toBe(2);
  });

  it('ciclo gravado no formato antigo (aba aberta com a versão anterior) é ignorado', () => {
    const sim = toWoodpecker(100);
    const w = sim.s.woodpecker!;
    sim.push({ type: 'woodpeckerCycleDone', payload: { setId: w.setId, cycle: 1, totalMs: 1, correct: 100, singleSession: true } as never });
    expect(sim.s.woodpecker!.cycles).toHaveLength(0);
  });
});

describe('proteções do fold', () => {
  it('conjunto no formato antigo, vazio ou de um bloco que não está esperando é ignorado', () => {
    const sim = toBlockEnd(0);
    const puzzles = buildWoodpecker(sim.s, 1, sim.packs, sim.rng, 100) as Puzzle[];
    sim.push({ type: 'woodpeckerCreated', payload: { setId: 'old', block: 1, puzzles } as never }); // sem horas nem s/puzzle
    sim.push({ type: 'woodpeckerCreated', payload: { setId: 'empty', block: 1, puzzles: [], hoursPerWeek: 3, secPerPuzzle: 90 } });
    sim.push({ type: 'woodpeckerCreated', payload: { setId: 'b2', block: 2, puzzles, hoursPerWeek: 3, secPerPuzzle: 90 } });
    expect(sim.s.woodpecker).toBeNull();
    expect(pendingIntro(sim.s)).toBe('woodpecker-1');
    sim.push({ type: 'woodpeckerCreated', payload: { setId: 'ok', block: 1, puzzles, hoursPerWeek: 3, secPerPuzzle: 90 } });
    expect(sim.s.woodpecker?.setId).toBe('ok');
  });

  it('tentativa de um puzzle fora do conjunto não conta no ciclo', () => {
    const sim = toWoodpecker(100);
    const w = sim.s.woodpecker!;
    sim.push({
      type: 'attempt',
      payload: {
        puzzleId: 'alien', theme: 'fork', phase: 'woodpecker', level: 'W', slot: 'woodpecker', sessionId: 'x', reuse: true, calcMode: false,
        timeMs: 1000, calcMs: 0, success: true, wrongMoveIdx: null, puzzleRating: 1300, len: 1, v: ['N', 'k', ''], userRatingBefore: 1500,
        tzOffset: 0, setId: w.setId, cycle: 1,
      },
    });
    expect(sim.s.woodpecker!.current.has('alien')).toBe(false);
  });

  it('conjunto vazio nunca fecha ciclo (sem dias infinitos)', () => {
    const s = initialState();
    s.ratingKnown = true;
    s.woodpecker = { setId: 'z', block: 1, puzzles: [], hoursPerWeek: 3, secPerPuzzle: 90, cycles: [], current: new Map() };
    const a = nextAuto(s, toBlockEnd(0).manifest, defaultPacks, () => 0.5, 0);
    expect(a?.kind === 'event' && a.body.type === 'woodpeckerCycleDone').toBe(false);
  });
});
