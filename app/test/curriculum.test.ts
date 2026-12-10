// Currículo completo com os pacotes reais (app/public/packs, gerados por tools/build_packs.py).
// Pulado quando os pacotes não existem (ex.: checkout sem build dos dados).
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { inSimulation } from '../src/core/fold';
import { expected } from '../src/core/rules';
import type { Packs } from '../src/core/selector';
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

  // Ratings em que a revisão encontrou travamentos (800, 1100, 1200, 2800) e um intermediário.
  it.each([800, 1100, 1200, 1600, 2800])('R = %i chega à Fase de Simulação sem travar', (R) => {
    const { manifest, packs } = data!;
    const lookup = new Map(Object.values(packs).flat().map((p) => [p.id, p]));
    const rng = mulberry32(R);
    const sim = new Sim(packs, manifest, lookup, rng);
    sim.push({ type: 'settingSet', payload: { key: 'rating', value: R } });
    sim.auto();
    const ends: string[] = [];
    let days = 0;
    for (; days < 500 && !inSimulation(sim.s); days++) {
      sim.day((pick) => {
        const ok = rng() < expected(R, pick.puzzle.rating);
        return { success: ok, timeMs: 6000 + Math.floor(rng() * 12000) };
      });
      ends.push(sim.last);
    }
    expect(ends.filter((e) => e === 'empty')).toEqual([]);
    expect(inSimulation(sim.s)).toBe(true);
    expect(sim.s.blocksDone.size).toBe(4);
  }, 300_000);
});
