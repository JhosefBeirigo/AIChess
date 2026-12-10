export interface Puzzle {
  id: string;
  fen: string;
  moves: string; // UCI; o 1º é do adversário
  rating: number;
  plays: number;
  len: number; // lances do jogador
  prof: 'B' | 'G' | 'BG';
  tags: string[];
  v: [string, string, string]; // [peça, setor, subtipo]
  theme?: string; // tema de origem (Woodpecker)
}

export interface ThemeManifest {
  file: string;
  bytes: number;
  minB: number;
  counts: { B: number[]; G: number[] };
}

export interface Manifest {
  version: string;
  dbDate: string;
  themes: Record<string, ThemeManifest>;
}

export type Phase = 'immersion' | 'deepening' | 'consolidation';
/** B básico, I intermediário, D difícil, W Woodpecker, L Leitner, M misto, N nivelamento. */
export type Level = 'B' | 'I' | 'D' | 'W' | 'L' | 'M' | 'N';
/** Papel do puzzle dentro da sessão (estende o payload do §4.4). */
export type Slot =
  | 'review' | 'warmup' | 'quota' | 'extra' | 'defense' | 'retest' | 'themeError' | 'weak'
  | 'woodpecker' | 'mix' | 'placement';

export interface Band {
  lo: number;
  hi: number;
}

export interface AttemptPayload {
  puzzleId: string;
  theme: string;
  phase: Phase | 'woodpecker' | 'simulation' | 'placement';
  level: Level;
  slot: Slot;
  sessionId: string;
  reuse: boolean;
  calcMode: boolean;
  timeMs: number;
  calcMs: number;
  calcGrade?: 'complete' | 'partial' | 'wrong'; // linha calculada no tabuleiro
  success: boolean;
  /** usou o botão Dica: não conta para rating/métrica e o puzzle volta para revisão */
  hint?: boolean;
  wrongMoveIdx: number | null;
  puzzleRating: number;
  len: number;
  v: [string, string, string];
  userRatingBefore: number;
  tzOffset: number; // minutos a somar ao UTC para obter a hora local
  setId?: string;
  cycle?: number;
}

export type ErrorCategory = 'visualization' | 'unknownPattern' | 'defenseIgnored' | 'rush';

export interface ThemeStarted {
  theme: string;
  cycle: 1 | 2;
  rt0: number;
  band: Band; // faixa Básica congelada
  goal: number; // 0.9 ou meta ajustada
  cutMs: number; // corte para puzzles de 1 lance
  reservedIds: string[];
}

export type Decision = 'toDeepening' | 'toConsolidation' | 'extend' | 'repeatCycle' | 'nextTheme';

export interface PhaseDecision {
  theme: string;
  cycle: 1 | 2;
  from: Phase;
  extensions: number; // extensões já aplicadas quando a decisão foi tomada
  decision: Decision;
  pending?: boolean;
  early?: boolean;
  passed?: boolean; // a métrica já foi atingida neste ciclo
  deferred?: boolean; // reteste adiado por falta de inéditos
}

export type EventBody =
  | { type: 'attempt'; payload: AttemptPayload }
  | { type: 'errorTagged'; payload: { attemptId: string; category: ErrorCategory } }
  | { type: 'settingSet'; payload: { key: SettingKey; value: number | boolean } }
  | { type: 'placementDone'; payload: { R: number } }
  | { type: 'woodpeckerCreated'; payload: { setId: string; block: number; puzzles: Puzzle[] } }
  | {
      type: 'woodpeckerCycleDone';
      payload: { setId: string; cycle: number; totalMs: number; correct: number; singleSession: boolean; tzOffset: number };
    }
  // undo: desfaz uma exclusão (mesmo tipo de evento, para aparelhos com versão antiga não recusarem a sincronização)
  | { type: 'puzzleExcluded'; payload: { puzzleId: string; reason: string; undo?: boolean } }
  | { type: 'themeStarted'; payload: ThemeStarted }
  | { type: 'phaseDecision'; payload: PhaseDecision }
  | { type: 'introSeen'; payload: { key: string; exampleIds: string[] } };

export type AppEvent = { id: string; deviceId: string; ts: number } & EventBody;

export type SettingKey = 'rating' | 'ceilingMin' | 'cutMs' | 'cutReview' | 'calcInImmersion' | 'lastBackup' | 'showReminder';
