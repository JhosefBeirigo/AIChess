// Currículo completo com os pacotes reais (app/public/packs, gerados por tools/build_packs.py).
// Pulado quando os pacotes não existem (ex.: checkout sem build dos dados).
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { inSimulation } from '../src/core/fold';
import { expected } from '../src/core/rules';
import { WP_SKIP_BELOW, type Packs } from '../src/core/selector';
import type { Manifest } from '../src/core/types';
import { decode } from '../src/data/packs';
import { Sim } from './sim';

const dir = new URL('../public/packs/', import.meta.url);
const has = existsSync(new URL('manifest.json', dir));

function load() {
  const manifest: Manifest = JSON.parse(readFileSync(new URL('manifest.json', dir), 'utf8'));
  const packs: Packs = {};
  for (const [k, t] of Object.entries(manifest.themes)) packs[k] = decode(JSON.parse(readFileSync(new URL(t.file, dir), 'utf8')));
  return { manifest, packs };
}

function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe.skipIf(!has)('currículo completo com pacotes reais', () => {
  const data = has ? load() : null;

  // Ratings em que a revisão encontrou travamentos (400 e 600: blocos sem puzzles fáceis; 800, 1100,
  // 1200, 2800) e um intermediário.
  it.each([400, 600, 800, 1100, 1200, 1600, 2800])('R = %i chega à Fase de Simulação sem travar', (R) => {
    const { manifest, packs } = data!;
    const lookup = new Map(Object.values(packs).flat().map((p) => [p.id, p]));
    const rng = mulberry32(R);
    const sim = new Sim(packs, manifest, lookup, rng);
    sim.push({ type: 'settingSet', payload: { key: 'rating', value: R } });
    sim.auto();
    const ends: string[] = [];
    let days = 0;
    // medido: 330–383 dias para R de 400 a 2800 (≈ 260 de Woodpecker, 65 por bloco); 420 pega uma regressão que alongue o curso
    for (; days < 420 && !inSimulation(sim.s); days++) {
      sim.day((pick) => {
        const ok = rng() < expected(R, pick.puzzle.rating);
        return { success: ok, timeMs: 6000 + Math.floor(rng() * 12000) };
      });
      ends.push(sim.last);
    }
    expect(ends.filter((e) => e === 'empty')).toEqual([]);
    expect(inSimulation(sim.s)).toBe(true);
    expect(sim.s.blocksDone.size).toBe(4);
    // um conjunto por bloco 1–4, de até 100 puzzles (o pedido no simulador), sem repetidos, em até 7
    // ciclos. Com rating baixo há poucos puzzles fáceis: o conjunto fica menor, ou o bloco é pulado
    // (menos de WP_SKIP_BELOW na faixa); a partir de 1.100 os quatro têm 100
    const skipped = sim.events.filter((e) => e.type === 'woodpeckerSkipped').map((e) => (e.payload as { block: number }).block);
    expect([...sim.s.woodpeckerDone.map((w) => w.block), ...skipped].sort()).toEqual([1, 2, 3, 4]);
    if (R >= 1100) expect(sim.s.woodpeckerDone).toHaveLength(4);
    for (const w of sim.s.woodpeckerDone) {
      if (R >= 1100) expect(w.puzzles).toHaveLength(100);
      expect(w.puzzles.length).toBeGreaterThanOrEqual(WP_SKIP_BELOW);
      expect(w.puzzles.length).toBeLessThanOrEqual(100);
      expect(new Set(w.puzzles.map((p) => p.id)).size).toBe(w.puzzles.length);
      expect(w.cycles.length).toBeLessThanOrEqual(7);
      // o ciclo fechado tem dias válidos e o registro bate com o conjunto
      for (const c of w.cycles) {
        expect(Number.isInteger(c.startDay) && c.endDay >= c.startDay).toBe(true);
        expect(c.missed.length).toBe(w.puzzles.length - c.correct);
      }
    }
  }, 300_000);
});
