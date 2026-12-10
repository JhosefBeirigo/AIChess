// Jogo de um puzzle: posição, validação do lance e resposta do adversário (§3.3).
import { Chess, normalizeMove } from 'chessops/chess';
import { parseFen, makeFen } from 'chessops/fen';
import { makeSan, parseSan } from 'chessops/san';
import { makeUci, parseUci } from 'chessops/util';
import type { Color, Move, NormalMove } from 'chessops/types';

export interface PuzzleGame {
  pos: Chess;
  solution: Move[]; // todos os lances, a partir do 1º do adversário
  ply: number; // próximo índice da solução
  player: Color;
}

const uciOf = (pos: Chess, m: Move) => makeUci(normalizeMove(pos, m));

export function startGame(fen: string, moves: string): PuzzleGame {
  const pos = Chess.fromSetup(parseFen(fen).unwrap()).unwrap();
  const solution = moves.split(' ').map((u) => parseUci(u)!);
  pos.play(solution[0]);
  return { pos, solution, ply: 1, player: pos.turn };
}

export type MoveResult = 'continue' | 'solved' | 'wrong';

/**
 * Aplica o lance do jogador. Acerto: o lance da solução, ou qualquer lance que dê mate.
 * O roque é comparado depois de normalizado ("rei captura torre").
 */
export function playUser(g: PuzzleGame, move: Move): MoveResult {
  const expected = g.solution[g.ply];
  const isExpected = uciOf(g.pos, move) === uciOf(g.pos, expected);
  const after = g.pos.clone();
  after.play(move);
  if (after.isCheckmate()) {
    g.pos = after;
    g.ply = g.solution.length;
    return 'solved';
  }
  if (!isExpected) return 'wrong';
  g.pos = after;
  g.ply++;
  return g.ply >= g.solution.length ? 'solved' : 'continue';
}

/** Resposta automática do adversário. */
export function playOpponent(g: PuzzleGame): Move | null {
  const m = g.solution[g.ply];
  if (!m || g.pos.turn === g.player) return null;
  g.pos.play(m);
  g.ply++;
  return m;
}

export const fenOf = (g: PuzzleGame) => makeFen(g.pos.toSetup());

/** Lances do jogador em SAN, a partir da posição jogável (para a solução e o modo cálculo). */
export function solutionSan(fen: string, moves: string): string[] {
  const g = startGame(fen, moves);
  const out: string[] = [];
  for (let i = 1; i < g.solution.length; i++) {
    out.push(makeSan(g.pos, g.solution[i]));
    g.pos.play(g.solution[i]);
  }
  return out;
}

/** Compara a linha digitada (SAN) com a solução: completo, parcial ou errado. */
export function gradeLine(fen: string, moves: string, typed: string): 'complete' | 'partial' | 'wrong' {
  const g = startGame(fen, moves);
  const tokens = typed
    .replace(/\d+\.(\.\.)?/g, ' ')
    .split(/[\s,]+/)
    .filter(Boolean);
  let matched = 0;
  for (let i = 1; i < g.solution.length && matched < tokens.length; i++) {
    const m = parseSan(g.pos, tokens[matched]);
    if (!m || uciOf(g.pos, m) !== uciOf(g.pos, g.solution[i])) break;
    g.pos.play(g.solution[i]);
    matched++;
  }
  if (matched === 0) return 'wrong';
  return matched >= g.solution.length - 1 ? 'complete' : 'partial';
}

export interface CalcResult {
  outcome: MoveResult; // 'wrong' = falha; 'solved' = acerto; 'continue' = segue ao vivo
  grade: 'complete' | 'partial' | 'wrong';
  applied: number; // lances da linha aplicados
  /** A defesa prevista diferiu da principal: não reprova, a linha para ali. */
  miss?: { predicted: string; actual: string };
  lastMove?: Move;
}

/**
 * Aplica a linha calculada (lances dos dois lados) ao puzzle, como se o jogador a jogasse:
 * - lance do jogador fora da solução (e sem mate) = falha, igual ao jogo ao vivo;
 * - resposta do adversário prevista diferente da principal NÃO reprova: a defesa principal é
 *   jogada e o puzzle continua ao vivo a partir dali (cálculo "parcial").
 */
export function applyCalculatedLine(g: PuzzleGame, line: Move[]): CalcResult {
  let lastMove: Move | undefined;
  for (let i = 0; i < line.length; i++) {
    const m = line[i];
    if (g.pos.turn === g.player) {
      const r = playUser(g, m);
      lastMove = m;
      if (r === 'wrong') return { outcome: 'wrong', grade: 'wrong', applied: i, lastMove };
      if (r === 'solved') return { outcome: 'solved', grade: 'complete', applied: i + 1, lastMove };
    } else {
      const expected = g.solution[g.ply];
      if (uciOf(g.pos, m) === uciOf(g.pos, expected)) {
        playOpponent(g);
        lastMove = expected;
        continue;
      }
      const miss = { predicted: makeSan(g.pos, m), actual: makeSan(g.pos, expected) };
      playOpponent(g);
      return { outcome: 'continue', grade: 'partial', applied: i, miss, lastMove: expected };
    }
  }
  // linha terminou antes do fim: responde pelo adversário, se for a vez dele, e segue ao vivo
  const reply = playOpponent(g);
  return { outcome: 'continue', grade: line.length ? 'partial' : 'wrong', applied: line.length, lastMove: reply ?? lastMove };
}

export const asNormal = (from: number, to: number, promotion?: NormalMove['promotion']): NormalMove => ({
  from,
  to,
  promotion,
});

export const lichessAnalysisUrl = (fen: string) => `https://lichess.org/analysis/${fen.replace(/ /g, '_')}`;
