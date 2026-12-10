// Eventos automáticos derivados do estado: decisões de fase, início de tema e Woodpecker.
import { decide, proposedCut } from './advance';
import { uuid } from './uuid';
import { THEMES } from './curriculum';
import type { State } from './fold';
import { woodpeckerDue } from './fold';
import { bandGoal } from './rules';
import { buildWoodpecker, planThemeStart, type Packs } from './selector';
import type { EventBody, Manifest, Puzzle } from './types';

export type Auto = { kind: 'event'; body: EventBody; copy?: Puzzle[] } | { kind: 'needPack'; theme: string } | null;

const PENALTY_MS = 30_000;

export function nextAuto(s: State, manifest: Manifest, packs: Packs, rng: () => number, tzOffset: number): Auto {
  if (!s.ratingKnown) return null;

  const w = s.woodpecker;
  if (w && w.current.size >= w.puzzles.length) {
    const results = [...w.current.values()];
    return {
      kind: 'event',
      body: {
        type: 'woodpeckerCycleDone',
        payload: {
          setId: w.setId,
          cycle: w.cycles.length + 1,
          totalMs: results.reduce((t, r) => t + r.timeMs + (r.success ? 0 : PENALTY_MS), 0),
          correct: results.filter((r) => r.success).length,
          singleSession: new Set(results.map((r) => r.sessionId)).size === 1,
          tzOffset,
        },
      },
    };
  }

  const d = decide(s);
  if (d) return { kind: 'event', body: { type: 'phaseDecision', payload: d } };
  if (s.progress || w) return null;

  const block = woodpeckerDue(s);
  if (block !== null) {
    const built = buildWoodpecker(s, block, packs, rng);
    if ('needPack' in built) return { kind: 'needPack', theme: built.needPack };
    return {
      kind: 'event',
      body: { type: 'woodpeckerCreated', payload: { setId: uuid(), block, puzzles: built } },
      copy: built,
    };
  }

  // proposta de corte pendente: o próximo tema espera a resposta do usuário
  if (!s.repeat && proposedCut(s)) return null;

  const cycle: 1 | 2 = s.repeat ? 2 : 1;
  const theme = s.repeat?.theme ?? THEMES[s.themeIndex]?.key;
  if (!theme) return null;
  const pack = packs[theme];
  if (!pack) return { kind: 'needPack', theme };
  const minB = manifest.themes[theme]?.minB ?? 400;
  const plan = planThemeStart(s, pack, minB, cycle, rng);
  return {
    kind: 'event',
    body: {
      type: 'themeStarted',
      payload: {
        theme,
        cycle,
        rt0: plan.rt0,
        band: plan.band,
        goal: bandGoal(plan.rt0, plan.band),
        cutMs: plan.cutMs,
        reservedIds: plan.reserved.map((p) => p.id),
      },
    },
    copy: plan.reserved,
  };
}
