// Regra de avanço e escada de recuperação (§3.2).
import { phaseDays, themeByKey } from './curriculum';
import type { Progress, State } from './fold';
import { cutMsOf, QUOTA } from './fold';
import { BLOCK, fullBlocks, metric, percentile, type Metric } from './rules';
import type { PhaseDecision } from './types';

export function requiredDays(p: Progress): number {
  const nominal = phaseDays(themeByKey(p.start.theme)!.days);
  if (p.phase === 'immersion') return nominal.immersion + p.extensions;
  // com avanço antecipado, Aprofundamento e Consolidação encolhem para o mínimo de 1 dia
  return p.early ? Math.min(1, nominal[p.phase]) : nominal[p.phase];
}

const blockMetric = (p: Progress, block: Progress['immersion']): Metric =>
  metric(block, p.start.goal, p.start.cutMs);

/** Métrica mais recente do tema, para exibição. */
export function currentMetric(p: Progress): Metric {
  const list = p.phase === 'consolidation' && p.retest.length ? p.retest : p.immersion;
  const blocks = fullBlocks(list);
  const open = list.slice(blocks.length * BLOCK);
  return blockMetric(p, open.length || !blocks.length ? open : blocks.at(-1)!);
}

export function decide(s: State): PhaseDecision | null {
  const p = s.progress;
  if (!p) return null;
  const theme = themeByKey(p.start.theme)!;
  const base = {
    theme: p.start.theme,
    cycle: p.start.cycle,
    from: p.phase,
    extensions: p.extensions,
  };
  const nominal = phaseDays(theme.days);

  if (p.phase === 'immersion') {
    const next = nominal.deepening ? 'toDeepening' : 'toConsolidation';
    const timeUp = p.daysDone >= requiredDays(p);
    const blocks = theme.rare ? [] : fullBlocks(p.immersion);
    const early =
      blocks.length >= 2 && blocks.slice(-2).every((b) => blockMetric(p, b).passed) && p.daysDone < nominal.immersion;
    if (early) return { ...base, decision: next, early: true, passed: true };
    if (!timeUp) return null;
    if (theme.rare) return { ...base, decision: next, passed: false };
    const last = blocks.at(-1);
    if (last && blockMetric(p, last).passed) return { ...base, decision: next, passed: true };
    if (p.start.cycle === 1 && p.extensions < 2) return { ...base, decision: 'extend' };
    return { ...base, decision: next, passed: false };
  }

  if (p.daysDone < requiredDays(p)) return null;
  if (p.phase === 'deepening') return { ...base, decision: 'toConsolidation', passed: p.passed };

  if (p.passed) return { ...base, decision: 'nextTheme', passed: true };
  const block = fullBlocks(p.retest).at(-1) ?? (p.retest.length >= 20 ? p.retest : null);
  if (block && blockMetric(p, block).passed) return { ...base, decision: 'nextTheme', passed: true };
  if (block && p.start.cycle === 1) return { ...base, decision: 'repeatCycle' };
  return { ...base, decision: 'nextTheme', pending: true };
}

/**
 * Calibração do corte de tempo (§3.2): devolve o novo corte proposto, em ms, ou null.
 * Só propõe quando o Bloco 0 terminou e o percentil 80 passa do corte atual.
 */
export function proposedCut(s: State): number | null {
  if (!s.done.hangingPiece || !s.done.mateIn1 || s.settings.cutMs !== undefined) return null;
  const times = ['hangingPiece', 'mateIn1']
    .flatMap((k) => s.history[k] ?? [])
    .filter((a) => a.success && a.len <= 1)
    .map((a) => a.timeMs);
  if (times.length < QUOTA.retest) return null;
  const p80 = percentile(times, 0.8);
  return p80 > cutMsOf(s) ? Math.min(30_000, Math.ceil(p80 / 1000) * 1000) : null;
}
