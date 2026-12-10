// Cores do tabuleiro. Preferência do aparelho (localStorage): aparência não entra no log de eventos.

export interface BoardTheme {
  key: string;
  label: string;
  light: string;
  dark: string;
}

/** Cores dos tabuleiros planos do Lichess. O padrão é o marrom do Lichess. */
export const BOARD_THEMES: BoardTheme[] = [
  { key: 'brown', label: 'Marrom (Lichess)', light: '#f0d9b5', dark: '#b58863' },
  { key: 'blue', label: 'Azul', light: '#dee3e6', dark: '#8ca2ad' },
  { key: 'green', label: 'Verde', light: '#ffffdd', dark: '#86a666' },
  { key: 'purple', label: 'Roxo', light: '#9f90b0', dark: '#7d4a8d' },
  { key: 'gray', label: 'Cinza', light: '#d8d8d8', dark: '#9a9a9a' },
  { key: 'olive', label: 'Oliva', light: '#e8e9b7', dark: '#a8a55a' },
];

const STORAGE = 'aichess.board';

export const boardThemeKey = (): string => localStorage.getItem(STORAGE) ?? 'brown';

function svg(light: string, dark: string): string {
  let rects = '';
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if ((x + y) % 2) rects += `<rect x="${x}" y="${y}" width="1" height="1"/>`;
  const body = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" shape-rendering="crispEdges"><rect width="8" height="8" fill="${light}"/><g fill="${dark}">${rects}</g></svg>`;
  return `url("data:image/svg+xml;base64,${btoa(body)}")`;
}

/** Aplica o tema sobrepondo o CSS marrom do chessground (casas e cor das coordenadas). */
export function applyBoardTheme(key = boardThemeKey()) {
  const t = BOARD_THEMES.find((x) => x.key === key) ?? BOARD_THEMES[0];
  localStorage.setItem(STORAGE, t.key);
  let el = document.getElementById('board-theme') as HTMLStyleElement | null;
  if (!el) {
    el = document.createElement('style');
    el.id = 'board-theme';
    document.head.appendChild(el);
  }
  // Coordenadas na cor da casa oposta, como no Lichess. Os números ficam na coluna da esquerda
  // (a1 escura para as brancas, h8 escura para as pretas) e as letras na fileira de baixo.
  // Ordem no DOM: fileiras 1→8 e colunas a→h, nas duas orientações.
  el.textContent = `
cg-board { background-color: ${t.light}; background-image: ${svg(t.light, t.dark)}; }
.orientation-white .ranks :nth-child(odd), .orientation-white .files :nth-child(odd),
.orientation-black .ranks :nth-child(even), .orientation-black .files :nth-child(even) { color: ${t.light}; }
.orientation-white .ranks :nth-child(even), .orientation-white .files :nth-child(even),
.orientation-black .ranks :nth-child(odd), .orientation-black .files :nth-child(odd) { color: ${t.dark}; }
`;
}

// Estilos de peças. 'cburnett' é o padrão do Lichess (já vem no CSS do chessground); os outros
// estão em public/pieces/<chave>/ (ver public/pieces/CREDITS.md para autores e licenças).
export interface PieceSet {
  key: string;
  label: string;
}

export const PIECE_SETS: PieceSet[] = [
  { key: 'cburnett', label: 'Lichess (padrão)' },
  { key: 'merida', label: 'Merida' },
  { key: 'chessnut', label: 'Chessnut' },
  { key: 'fantasy', label: 'Fantasy' },
  { key: 'celtic', label: 'Celtic' },
];

const PIECE_STORAGE = 'aichess.pieces';
const ROLES: Record<string, string> = { pawn: 'P', knight: 'N', bishop: 'B', rook: 'R', queen: 'Q', king: 'K' };

export const pieceSetKey = (): string => localStorage.getItem(PIECE_STORAGE) ?? 'cburnett';

/** URL da imagem de uma peça no estilo escolhido (para miniaturas no seletor). */
export const pieceUrl = (set: string, color: 'w' | 'b', role: string) => `${import.meta.env.BASE_URL}pieces/${set}/${color}${role}.svg`;

/** Aplica o estilo sobrepondo as imagens do chessground (vale também para o selo e a promoção). */
export function applyPieceSet(key = pieceSetKey()) {
  const set = PIECE_SETS.find((x) => x.key === key) ?? PIECE_SETS[0];
  try {
    localStorage.setItem(PIECE_STORAGE, set.key);
  } catch {
    /* sem armazenamento: vale até fechar */
  }
  let el = document.getElementById('piece-set') as HTMLStyleElement | null;
  if (!el) {
    el = document.createElement('style');
    el.id = 'piece-set';
    document.head.appendChild(el);
  }
  el.textContent =
    set.key === 'cburnett'
      ? ''
      : Object.entries(ROLES)
          .flatMap(([role, r]) =>
            (['white', 'black'] as const).map(
              (c) => `.cg-wrap piece.${role}.${c} { background-image: url("${pieceUrl(set.key, c === 'white' ? 'w' : 'b', r)}"); }`,
            ),
          )
          .join('\n');
}
