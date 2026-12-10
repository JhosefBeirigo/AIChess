import { Chessground } from 'chessground';
import type { Api } from 'chessground/api';
import type { Config } from 'chessground/config';
import type { DrawShape } from 'chessground/draw';
import type { Key } from 'chessground/types';
import { useEffect, useRef } from 'preact/hooks';
import 'chessground/assets/chessground.base.css';
import 'chessground/assets/chessground.brown.css';
import 'chessground/assets/chessground.cburnett.css';

/**
 * Tabuleiro chessground.
 * Setas e círculos:
 * - PC: clique direito e arraste (do chessground). Shift/Ctrl = vermelho, Alt = azul, os dois = amarelo.
 * - Celular: segure um dedo fora do tabuleiro e arraste outro dedo no tabuleiro (implementado aqui).
 *   Tocar e soltar na mesma casa faz um círculo; repetir a mesma seta/círculo apaga.
 */
export function Board({ config, onApi }: { config: Config; onApi?: (api: Api) => void }) {
  const wrap = useRef<HTMLDivElement>(null);
  const el = useRef<HTMLDivElement>(null);
  const api = useRef<Api | null>(null);
  const lastFen = useRef(config.fen);

  useEffect(() => {
    api.current = Chessground(el.current!, config);
    onApi?.(api.current);
    return () => api.current?.destroy();
  }, []);

  // Só reenvia a posição quando ela mudou (ou o tabuleiro saiu dela, ex.: lance errado ou promoção
  // cancelada): reenviar a mesma posição apagaria as setas desenhadas pelo usuário.
  useEffect(() => {
    const cg = api.current;
    if (!cg) return;
    const { fen, ...rest } = config;
    if (fen !== undefined && (fen !== lastFen.current || cg.getFen() !== fen.split(' ')[0])) {
      lastFen.current = fen;
      cg.set(config);
    } else cg.set(rest);
  }, [config]);

  useEffect(() => twoFingerDrawing(wrap.current!, () => api.current), []);

  return (
    <div class="board-wrap" ref={wrap}>
      <div ref={el} class="cg-wrap" />
    </div>
  );
}

/** Celular: um dedo parado fora do tabuleiro + outro arrastando no tabuleiro desenha uma seta. */
function twoFingerDrawing(wrap: HTMLElement, getApi: () => Api | null): () => void {
  let cur: { id: number; orig: Key; dest?: Key; base: DrawShape[] } | null = null;
  // tabuleiro só de análise (solução, exemplos): um dedo rola a página; um toque curto apaga as setas
  let tap: { id: number; x: number; y: number } | null = null;
  const analysisOnly = (cg: Api) => !cg.state.draggable.enabled && !cg.state.selectable.enabled;

  const keyAt = (x: number, y: number): Key | undefined => {
    const cg = getApi();
    const board = wrap.querySelector('cg-board');
    if (!cg || !board) return;
    const b = board.getBoundingClientRect();
    const f = Math.floor(((x - b.left) / b.width) * 8);
    const r = Math.floor(((y - b.top) / b.height) * 8);
    if (f < 0 || f > 7 || r < 0 || r > 7) return;
    const white = cg.state.orientation === 'white';
    return `${'abcdefgh'[white ? f : 7 - f]}${white ? 8 - r : r + 1}` as Key;
  };
  const preview = () => {
    const cg = getApi();
    // mantém as marcas automáticas que já estavam (ex.: círculo da Dica) e acrescenta a prévia
    if (cg && cur) cg.setAutoShapes([...cur.base, { orig: cur.orig, dest: cur.dest, brush: 'green' }]);
  };
  const find = (list: TouchList, id: number) => [...list].find((t) => t.identifier === id);

  const onStart = (e: TouchEvent) => {
    const cg = getApi();
    if (cur || !cg || cg.state.viewOnly) return;
    if (e.touches.length < 2) {
      if (analysisOnly(cg)) {
        // o chessground cancelaria a rolagem ao tocar perto de uma peça; aqui não há o que mover
        e.stopPropagation();
        const t = e.changedTouches[0];
        tap = { id: t.identifier, x: t.clientX, y: t.clientY };
      }
      return;
    }
    tap = null;
    // pelo menos um dedo fora do tabuleiro (a "âncora") e o novo dedo dentro dele
    if (![...e.touches].some((t) => !wrap.contains(t.target as Node))) return;
    const t = [...e.changedTouches].find((x) => wrap.contains(x.target as Node));
    const k = t && keyAt(t.clientX, t.clientY);
    if (!t || !k) return;
    e.preventDefault(); // sem zoom de pinça
    e.stopPropagation(); // o chessground não vê este toque (não move peça)
    cg.cancelMove();
    cur = { id: t.identifier, orig: k, base: cg.state.drawable.autoShapes };
    preview();
  };
  const onMove = (e: TouchEvent) => {
    const t = cur && find(e.changedTouches, cur.id);
    if (!cur || !t) return;
    e.preventDefault();
    e.stopPropagation();
    const k = keyAt(t.clientX, t.clientY);
    if (k) {
      cur.dest = k === cur.orig ? undefined : k;
      preview();
    }
  };
  const onEnd = (e: TouchEvent) => {
    const tt = tap && find(e.changedTouches, tap.id);
    if (tap && tt) {
      if (e.type === 'touchend' && Math.hypot(tt.clientX - tap.x, tt.clientY - tap.y) < 10) getApi()?.setShapes([]);
      tap = null;
    }
    const t = cur && find(e.changedTouches, cur.id);
    if (!cur || !t) return;
    e.preventDefault();
    e.stopPropagation();
    const cg = getApi();
    if (cg && e.type === 'touchend') {
      const { orig, dest } = cur;
      const shapes = cg.state.drawable.shapes;
      const same = (s: DrawShape) => s.orig === orig && s.dest === dest;
      cg.setShapes(shapes.some(same) ? shapes.filter((s) => !same(s)) : [...shapes, { orig, dest, brush: 'green' }]);
    }
    cg?.setAutoShapes(cur.base);
    cur = null;
  };

  const opts = { capture: true, passive: false } as const;
  wrap.addEventListener('touchstart', onStart, opts);
  document.addEventListener('touchmove', onMove, opts);
  document.addEventListener('touchend', onEnd, opts);
  document.addEventListener('touchcancel', onEnd, opts);
  return () => {
    wrap.removeEventListener('touchstart', onStart, opts);
    document.removeEventListener('touchmove', onMove, opts);
    document.removeEventListener('touchend', onEnd, opts);
    document.removeEventListener('touchcancel', onEnd, opts);
  };
}

// elemento <piece> do chessground (não é um elemento HTML conhecido pelo JSX)
export const CgPiece = 'piece' as unknown as 'i';

/** Selo bem visível com a cor que joga: fundo da cor da peça. */
export function TurnBadge({ color, children }: { color: 'white' | 'black'; children?: preact.ComponentChildren }) {
  return (
    <div class={`turn-badge ${color}`}>
      {/* rei no mesmo desenho das peças do tabuleiro (sprite do chessground dentro de .cg-wrap) */}
      <span class="cg-wrap turn-icon" aria-hidden="true"><CgPiece class={`king ${color}`} /></span>
      <span>{children ?? <>Você joga com as <strong>{color === 'white' ? 'Brancas' : 'Pretas'}</strong></>}</span>
    </div>
  );
}

export type { Key };
