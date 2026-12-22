// Conteúdo didático: guia do método, apresentação de tema e exemplos com solução passo a passo.
import type { Key } from 'chessground/types';
import { chessgroundMove } from 'chessops/compat';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { METHOD_PAGES, INTROS, SIMULATION_INTRO } from '../content/themes';
import { phaseDays, themeByKey, themeName, THEMES } from '../core/curriculum';
import { fenOf, solutionSan, startGame } from '../core/play';
import { pickExamples } from '../core/selector';
import type { Puzzle } from '../core/types';
import { store, useStore } from '../store';
import { Board, TurnBadge } from './Board';
import { WoodpeckerSetup } from './woodpecker';

/** Tabuleiro com a solução passo a passo. `hidden`: começa escondendo a solução (exercício). */
export function SolutionStepper({ puzzle, hidden = false, keys = false, main = false }: { puzzle: Puzzle; hidden?: boolean; keys?: boolean; main?: boolean }) {
  const sans = useMemo(() => solutionSan(puzzle.fen, puzzle.moves), [puzzle.id]);
  const [step, setStep] = useState(0);
  const [show, setShow] = useState(!hidden);
  const view = useMemo(() => {
    const g = startGame(puzzle.fen, puzzle.moves);
    for (let i = 1; i <= step; i++) g.pos.play(g.solution[i]);
    return { fen: fenOf(g), last: chessgroundMove(g.solution[step]) as Key[], player: g.player };
  }, [step, puzzle.id]);
  const orientation = startGame(puzzle.fen, puzzle.moves).player;
  // memorizado: o pai re-renderiza a cada 250 ms (relógio) e não precisa redesenhar o tabuleiro
  const config = useMemo(
    () => ({
      fen: view.fen, orientation, lastMove: view.last, coordinates: true, viewOnly: false,
      movable: { free: false, color: undefined }, draggable: { enabled: false }, selectable: { enabled: false },
    }),
    [view, orientation],
  );
  // PC: setas ← → percorrem a solução
  useEffect(() => {
    if (!keys || !show) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && e.target.closest('input, textarea, select')) return;
      if (e.key === 'ArrowLeft') setStep((x) => Math.max(0, x - 1));
      else if (e.key === 'ArrowRight') setStep((x) => Math.min(sans.length, x + 1));
      else return;
      e.preventDefault();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [keys, show, sans.length]);

  return (
    <div class={main ? 'solution-main' : ''}>
      <div class="solution-board">
        {/* sem mover peças, mas com setas (clique direito / dois dedos) para analisar */}
        <Board config={config} />
      </div>
      {!show ? (
        <div class="row">
          <TurnBadge color={orientation}><strong>{orientation === 'white' ? 'Brancas' : 'Pretas'}</strong> jogam. Encontre o lance.</TurnBadge>
          <button onClick={() => setShow(true)}>Ver solução</button>
        </div>
      ) : (
        <div class="row">
          <button disabled={step === 0} onClick={() => setStep(step - 1)} aria-label="Lance anterior">◀</button>
          <span class="moves">
            {sans.map((san, i) => (
              <span class={i < step ? 'played' : ''}>{san} </span>
            ))}
          </span>
          <button disabled={step >= sans.length} onClick={() => setStep(step + 1)} aria-label="Próximo lance">▶</button>
          {keys && <kbd class="desktop-only">← →</kbd>}
        </div>
      )}
    </div>
  );
}

/** Guia do método: mostrado na primeira abertura e em Config → Como funciona. */
export function MethodGuide({ onDone, doneLabel = 'Começar' }: { onDone: () => void; doneLabel?: string }) {
  const [i, setI] = useState(0);
  const page = METHOD_PAGES[i];
  const last = i === METHOD_PAGES.length - 1;
  return (
    <div class="card guide">
      <div class="muted small">{i + 1} de {METHOD_PAGES.length}</div>
      <h2>{page.title}</h2>
      {page.body.map((p) => <p>{p}</p>)}
      <div class="dots">{METHOD_PAGES.map((_, k) => <i class={k === i ? 'on' : ''} />)}</div>
      <div class="row">
        {i > 0 && <button onClick={() => setI(i - 1)}>Voltar</button>}
        <button class="primary" onClick={() => (last ? onDone() : setI(i + 1))}>{last ? doneLabel : 'Próximo'}</button>
        {!last && <button class="ghost" onClick={onDone}>Pular</button>}
      </div>
    </div>
  );
}

function ThemeTheory({ theme }: { theme: string }) {
  const intro = INTROS[theme];
  const th = themeByKey(theme)!;
  const index = THEMES.findIndex((t) => t.key === theme);
  const prev = THEMES[index - 1];
  const nominal = phaseDays(th.days);
  return (
    <>
      <div class="muted small">Bloco {th.block} · tema {index + 1} de {THEMES.length} · {th.days} dias</div>
      <h2>{themeName(theme)}</h2>
      <h3>Por que agora{prev ? `, depois de ${prev.label}` : ''}</h3>
      <p>{intro.transition}</p>
      <h3>A ideia</h3>
      <p>{intro.idea}</p>
      <h3>Como reconhecer</h3>
      <ul>{intro.recognize.map((x) => <li>{x}</li>)}</ul>
      <h3>Como executar</h3>
      <ul>{intro.how.map((x) => <li>{x}</li>)}</ul>
      <h3>Erros comuns</h3>
      <ul>{intro.pitfalls.map((x) => <li>{x}</li>)}</ul>
      <p class="small muted">
        Plano: {nominal.immersion} {nominal.immersion === 1 ? 'dia' : 'dias'} de Imersão
        {nominal.deepening ? `, ${nominal.deepening} de Aprofundamento` : ''}, {nominal.consolidation} de Consolidação.
        {!nominal.deepening && ' Temas curtos de um lance pulam o Aprofundamento.'}
      </p>
    </>
  );
}

function Examples({ puzzles }: { puzzles: Puzzle[] }) {
  if (!puzzles.length) return null;
  return (
    <>
      <h3>Exemplos</h3>
      <p class="small muted">Tente achar o lance antes de ver a solução. Estes exemplos não voltam como puzzles do tema.</p>
      {puzzles.map((p, i) => (
        <div class="example">
          <div class="small muted">Exemplo {i + 1} · rating {p.rating}</div>
          <SolutionStepper puzzle={p} hidden />
        </div>
      ))}
    </>
  );
}

/**
 * Apresentação obrigatória antes de começar um tema (ou o Woodpecker, ou a Simulação).
 * Ao confirmar, grava `introSeen` com os exemplos (que ficam fora do treino).
 */
export function IntroGate({ introKey, onStart, onExit }: { introKey: string; onStart: () => void; onExit: () => void }) {
  // fim de bloco: a apresentação do Woodpecker é também a montagem do conjunto
  if (introKey.startsWith('woodpecker-'))
    return <WoodpeckerSetup block={+introKey.slice('woodpecker-'.length)} introKey={introKey} onStart={onStart} onExit={onExit} />;
  return <TopicIntro introKey={introKey} onStart={onStart} onExit={onExit} />;
}

function TopicIntro({ introKey, onStart, onExit }: { introKey: string; onStart: () => void; onExit: () => void }) {
  const s = useStore().state;
  const [examples, setExamples] = useState<Puzzle[] | null>(null);
  const isTheme = !!INTROS[introKey];

  useEffect(() => {
    if (!isTheme) return setExamples([]);
    store
      .ensurePack(introKey)
      .then((pack) => setExamples(pickExamples(s, pack, s.progress?.start.band ?? { lo: s.R - 600, hi: s.R - 300 })))
      .catch(() => setExamples([]));
  }, [introKey]);

  const start = async () => {
    await store.emit({ type: 'introSeen', payload: { key: introKey, exampleIds: (examples ?? []).map((p) => p.id) } }, examples ?? []);
    onStart();
  };

  const text = introKey === 'simulation' ? SIMULATION_INTRO : null;
  return (
    <div class="stack">
      <div class="card intro">
        {isTheme ? <ThemeTheory theme={introKey} /> : text && (
          <>
            <h2>{text.title}</h2>
            {text.body.map((p) => <p>{p}</p>)}
          </>
        )}
        {isTheme && (examples === null ? <p class="muted">Carregando exemplos…</p> : <Examples puzzles={examples} />)}
      </div>
      <div class="row sticky-actions">
        <button class="primary big" disabled={examples === null} onClick={start}>
          {isTheme ? 'Começar o tema' : 'Começar'}
        </button>
        <button onClick={onExit}>Depois</button>
      </div>
    </div>
  );
}

/** Teoria do tema para consulta a qualquer momento (Progresso → tema). */
export function ThemeStudy({ theme }: { theme: string }) {
  const s = useStore().state;
  const ids = s.introSeen.get(theme);
  const examples = (ids ?? []).map((id) => store.lookup.get(id)).filter((p): p is Puzzle => !!p);
  return (
    <div class="card intro">
      <ThemeTheory theme={theme} />
      {ids ? <Examples puzzles={examples} /> : <p class="small muted">Os exemplos aparecem quando o tema começar.</p>}
    </div>
  );
}
