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

export const asNormal = (from: number, to: number, promotion?: NormalMove['promotion']): NormalMove => ({
  from,
  to,
  promotion,
});

export const lichessAnalysisUrl = (fen: string) => `https://lichess.org/analysis/${fen.replace(/ /g, '_')}`;
