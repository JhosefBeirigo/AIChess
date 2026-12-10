import { Chessground } from 'chessground';
import type { Api } from 'chessground/api';
import type { Config } from 'chessground/config';
import type { Key } from 'chessground/types';
import { useEffect, useRef } from 'preact/hooks';
import 'chessground/assets/chessground.base.css';
import 'chessground/assets/chessground.brown.css';
import 'chessground/assets/chessground.cburnett.css';

export function Board({ config, onApi }: { config: Config; onApi?: (api: Api) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const api = useRef<Api | null>(null);

  useEffect(() => {
    api.current = Chessground(el.current!, config);
    onApi?.(api.current);
    return () => api.current?.destroy();
  }, []);

  useEffect(() => {
    api.current?.set(config);
  }, [config]);

  return (
    <div class="board-wrap">
      <div ref={el} class="cg-wrap" />
    </div>
  );
}

// elemento <piece> do chessground (não é um elemento HTML conhecido pelo JSX)
const CgPiece = 'piece' as unknown as 'i';

/** Selo bem visível com a cor que joga: fundo da cor da peça. */
export function TurnBadge({ color, children }: { color: 'white' | 'black'; children?: preact.ComponentChildren }) {
  return (
    <div class={`turn-badge ${color}`} role="status">
      {/* rei no mesmo desenho das peças do tabuleiro (sprite do chessground dentro de .cg-wrap) */}
      <span class="cg-wrap turn-icon" aria-hidden="true"><CgPiece class={`king ${color}`} /></span>
      <span>{children ?? <>Você joga com as <strong>{color === 'white' ? 'Brancas' : 'Pretas'}</strong></>}</span>
    </div>
  );
}

export type { Key };
