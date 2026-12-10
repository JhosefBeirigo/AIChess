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
  // Sem 20 inéditos para o reteste: a checagem fica adiada e o tema segue como pendente,
  // com peso dobrado no misto e prioridade no Woodpecker (§3.2, §4.3).
  return { ...base, decision: 'nextTheme', pending: true, deferred: !block };
}

export interface CutProposal {
  stage: 1 | 2;
  value: number; // ms, para puzzles de 1 lance
  reason: string;
}

const roundCut = (ms: number) => Math.min(30_000, Math.ceil(ms / 1000) * 1000);

/**
 * Calibração do corte de tempo (§3.2). Enquanto houver proposta sem resposta, o próximo
 * tema não começa (orchestrate), para que o corte aceito já valha nele.
 * Etapa 1: fim do Bloco 0, percentil 80 dos acertos acima do corte atual.
 * Etapa 2: depois de `fork` e `pin`, se mais de 50% dos blocos reprovaram só pelo tempo.
 */
export function proposedCut(s: State): CutProposal | null {
  const cut = cutMsOf(s);
  if (s.done.hangingPiece && s.done.mateIn1 && s.settings.cutMs === undefined) {
    const times = ['hangingPiece', 'mateIn1']
      .flatMap((k) => s.history[k] ?? [])
      .filter((a) => a.success && a.len <= 1 && a.level === 'B')
      .map((a) => a.timeMs);
    const p80 = percentile(times, 0.8);
    if (times.length >= QUOTA.retest && p80 > cut)
      return { stage: 1, value: roundCut(p80), reason: `No Bloco 0, 80% dos seus acertos levaram até ${roundCut(p80) / 1000}s.` };
  }
  if (s.done.fork && s.done.pin && s.settings.cutReview === undefined) {
    const attempts = ['fork', 'pin'].flatMap((k) => (s.history[k] ?? []).filter((a) => a.level === 'B'));
    const blocks = ['fork', 'pin'].flatMap((k) =>
      fullBlocks((s.history[k] ?? []).filter((a) => a.level === 'B')).map((b) => ({ b, goal: s.goals[k] ?? 0.9 })),
    );
    if (!blocks.length) return null;
    const timeOnly = blocks.filter(({ b, goal }) => {
      const m = metric(b, goal, cut);
      return m.accuracyOk && !m.timeOk;
    }).length;
    if (timeOnly / blocks.length <= 0.5) return null;
    // tempos normalizados para 1 lance (o corte de 2 lances é ×1,5)
    const times = attempts.filter((a) => a.success).map((a) => (a.len > 1 ? a.timeMs / 1.5 : a.timeMs));
    const value = roundCut(percentile(times, 0.8));
    return value > cut
      ? { stage: 2, value, reason: `Em ${timeOnly} de ${blocks.length} blocos de Garfo e Cravada você atingiu o acerto, mas reprovou só pelo tempo.` }
      : null;
  }
  return null;
}
