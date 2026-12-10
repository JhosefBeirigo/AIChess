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

export type { Key };
