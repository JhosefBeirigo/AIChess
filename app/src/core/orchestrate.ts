// Eventos automáticos derivados do estado: decisões de fase, início de tema e fim de ciclo
// do Woodpecker. O conjunto Woodpecker não é automático: o usuário o monta (tela guiada).
import { decide, proposedCut } from './advance';
import { THEMES } from './curriculum';
import type { State } from './fold';
import { woodpeckerDue } from './fold';
import { bandGoal } from './rules';
import { planThemeStart, type Packs } from './selector';
import type { EventBody, Manifest, Puzzle } from './types';
import { resultMs } from './woodpecker';

export type Auto = { kind: 'event'; body: EventBody; copy?: Puzzle[] } | { kind: 'needPack'; theme: string } | null;

export function nextAuto(s: State, manifest: Manifest, packs: Packs, rng: () => number, tzOffset: number): Auto {
  if (!s.ratingKnown) return null;

  const w = s.woodpecker;
  if (w && w.puzzles.length > 0 && w.current.size >= w.puzzles.length) {
    const results = [...w.current.values()];
    const days = results.map((r) => r.day);
    return {
      kind: 'event',
      body: {
        type: 'woodpeckerCycleDone',
        payload: {
          setId: w.setId,
          cycle: w.cycles.length + 1,
          totalMs: results.reduce((t, r) => t + resultMs(r), 0),
          rawMs: results.reduce((t, r) => t + r.timeMs, 0),
          correct: results.filter((r) => r.success).length,
          missed: [...w.current].filter(([, r]) => !r.success).map(([id]) => id),
          startDay: Math.min(...days),
          endDay: Math.max(...days),
          tzOffset,
        },
      },
    };
  }

  const d = decide(s);
  if (d) return { kind: 'event', body: { type: 'phaseDecision', payload: d } };
  if (s.progress || w) return null;

  // bloco concluído: o currículo espera o usuário montar o conjunto; só carrega os pacotes dele
  const block = woodpeckerDue(s);
  if (block !== null) {
    const missing = THEMES.find((t) => t.block === block && !packs[t.key]);
    return missing ? { kind: 'needPack', theme: missing.key } : null;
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
