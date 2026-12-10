// Tela de treino e pós-erro (§3.3, §3.4).
import type { Api } from 'chessground/api';
import type { Config } from 'chessground/config';
import type { Key } from 'chessground/types';
import { chessgroundDests, chessgroundMove } from 'chessops/compat';
import { parseSquare } from 'chessops/util';
import type { Role } from 'chessops/types';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { themeByKey, themeName } from '../core/curriculum';
import { placementResult } from '../core/selector';
import { backlogTooBig, next, pauseDays, today, type Next, type Pick, type SessionCtx } from '../core/selector';
import { asNormal, fenOf, gradeLine, lichessAnalysisUrl, playOpponent, playUser, solutionSan, startGame, type PuzzleGame } from '../core/play';
import { tzOffsetNow } from '../core/rules';
import type { ErrorCategory } from '../core/types';
import { store, useStore } from '../store';
import { Board } from './Board';
import { CutCard } from './screens';
import { proposedCut } from '../core/advance';

/** Cronômetro que pausa com a aba oculta e durante as respostas do adversário. */
class Clock {
  private acc = 0;
  private since: number | null = null;
  private paused = false;
  constructor() {
    document.addEventListener('visibilitychange', this.vis);
  }
  private vis = () => (document.hidden ? this.stop() : !this.paused && this.start());
  start() {
    this.paused = false;
    if (this.since === null && !document.hidden) this.since = performance.now();
  }
  stop() {
    if (this.since !== null) this.acc += performance.now() - this.since;
    this.since = null;
  }
  pause() {
    this.stop();
    this.paused = true;
  }
  get ms() {
    return Math.round(this.acc + (this.since === null ? 0 : performance.now() - this.since));
  }
  dispose() {
    document.removeEventListener('visibilitychange', this.vis);
  }
}

const CATEGORIES: [ErrorCategory, string, string][] = [
  ['visualization', 'Visualização', 'Não vi um lance ou uma casa na linha.'],
  ['unknownPattern', 'Padrão desconhecido', 'Não reconheci o padrão tático.'],
  ['defenseIgnored', 'Defesa ignorada', 'Não considerei a resposta/ameaça do adversário.'],
  ['rush', 'Pressa', 'Movi sem calcular até o fim.'],
];

const PHASE_LABEL: Record<string, string> = {
  immersion: 'Imersão', deepening: 'Aprofundamento', consolidation: 'Consolidação',
  woodpecker: 'Woodpecker', simulation: 'Simulação', placement: 'Nivelamento',
};

const SLOT_LABEL: Record<string, string> = {
  review: 'Revisão', warmup: 'Revisão de retorno', quota: '', extra: 'Extra', defense: 'Defesa',
  retest: 'Reteste', themeError: 'Erros do tema', weak: 'Tema mais fraco', woodpecker: '', mix: '', placement: '',
};

function newCtx(): SessionCtx {
  const s = store.state;
  const now = Date.now();
  const tz = tzOffsetNow(now);
  const ceilingMs = ((s.settings.ceilingMin as number | undefined) ?? 60) * 60_000;
  const ctx: SessionCtx = {
    id: crypto.randomUUID(), startTs: now, now, tzOffset: tz, ceilingMs, reviewMs: 0, warmupMs: 0,
    reviewOnly: false, warmup: false, continueExtra: false, lookup: store.lookup, rng: Math.random,
  };
  ctx.reviewOnly = backlogTooBig(s, today(ctx), ceilingMs);
  ctx.warmup = !!s.progress && pauseDays(s, today(ctx)) > 2;
  return ctx;
}

async function resolveNext(ctx: SessionCtx): Promise<Next> {
  for (let i = 0; i < 10; i++) {
    await store.runAuto();
    const n = next(store.state, store.packs, { ...ctx, now: Date.now() });
    if (n.kind !== 'needPack') return n;
    await store.ensurePack(n.theme);
  }
  return { kind: 'done', reason: 'empty' };
}

const DONE_TEXT: Record<string, string> = {
  ceiling: 'Teto da sessão atingido.',
  quota: 'Cota do dia cumprida.',
  reviewOnly: 'Revisões concluídas.',
  woodpeckerRest: 'Ciclo Woodpecker de hoje concluído. O próximo fica para amanhã.',
  extraLimit: 'Limite de 20 extras por dia atingido.',
  empty: 'Não há mais puzzles disponíveis para esta etapa agora.',
};

export function Train({ onExit }: { onExit: () => void }) {
  const st = useStore();
  const [ctxValue] = useState<SessionCtx>(newCtx);
  const ctx = { current: ctxValue };
  const [cur, setCur] = useState<Next | null>(null);
  const [count, setCount] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const advance = async () => {
    setCur(null);
    setError(null);
    try {
      const s = store.state;
      if (!s.ratingKnown && s.placement.length >= 20) {
        await store.emit({ type: 'placementDone', payload: { R: placementResult(s) } });
      }
      setCur(await resolveNext(ctx.current));
    } catch (e) {
      setError(navigator.onLine ? (e as Error).message : 'Sem conexão e o pacote de puzzles necessário ainda não está no aparelho.');
    }
  };

  useEffect(() => {
    advance();
  }, []);

  if (error)
    return (
      <div class="card">
        <h2>Não foi possível continuar</h2>
        <p>{error}</p>
        <div class="row">
          <button class="primary" onClick={advance}>Tentar de novo</button>
          <button onClick={onExit}>Voltar</button>
        </div>
      </div>
    );
  if (!cur) return <div class="center muted">Carregando…</div>;
  if (cur.kind === 'offerExtra')
    return (
      <div class="card">
        <h2>Cota do dia cumprida</h2>
        <p>Você pode continuar com até 20 puzzles a mais hoje (contam para a métrica, não para os dias).</p>
        <div class="row">
          <button class="primary" onClick={() => { ctx.current.continueExtra = true; advance(); }}>Continuar</button>
          <button onClick={onExit}>Encerrar</button>
        </div>
      </div>
    );
  if (cur.kind !== 'puzzle' && proposedCut(st.state))
    return (
      <div class="stack">
        <CutCard onAnswered={advance} />
        <button onClick={onExit}>Voltar</button>
      </div>
    );
  if (cur.kind !== 'puzzle')
    return (
      <div class="card">
        <h2>Sessão encerrada</h2>
        <p>{cur.kind === 'done' ? DONE_TEXT[cur.reason] : ''}</p>
        <p class="muted">{count} puzzles nesta sessão.</p>
        <button class="primary" onClick={onExit}>Voltar</button>
      </div>
    );

  return (
    <PuzzleView
      key={`${cur.puzzle.id}-${count}`}
      pick={cur}
      ctx={ctx.current}
      onDone={() => { setCount((c) => c + 1); advance(); }}
      onExit={onExit}
    />
  );
}

type Stage = 'calc' | 'play' | 'diagnose' | 'review';

function PuzzleView({ pick, ctx, onDone, onExit }: { pick: Pick; ctx: SessionCtx; onDone: () => void; onExit: () => void }) {
  const s = useStore().state;
  const [gameValue] = useState<PuzzleGame>(() => startGame(pick.puzzle.fen, pick.puzzle.moves));
  const [clockValue] = useState(() => new Clock());
  const game = useRef(gameValue);
  const clock = useRef(clockValue);
  const calcMs = useRef(0);
  const api = useRef<Api | null>(null);
  const attemptId = useRef<string | null>(null);
  const calcMode = pick.calcRequired;
  const [stage, setStage] = useState<Stage>(calcMode ? 'calc' : 'play');
  const [typed, setTyped] = useState('');
  const [grade, setGrade] = useState<string | null>(null);
  const [result, setResult] = useState<boolean | null>(null);
  const [promo, setPromo] = useState<{ from: Key; to: Key } | null>(null);
  const [fen, setFen] = useState(fenOf(game.current));
  const [lastMove, setLastMove] = useState<Key[] | undefined>(chessgroundMove(game.current.solution[0]) as Key[]);
  const [tick, setTick] = useState(0);
  const showReminder = s.settings.showReminder !== false;
  const orientation = game.current.player;

  useEffect(() => {
    clock.current.start();
    const t = setInterval(() => setTick((x) => x + 1), 250);
    return () => { clearInterval(t); clock.current.dispose(); };
  }, []);

  const finish = async (success: boolean) => {
    clock.current.pause();
    setResult(success);
    const e = await store.emit(
      {
        type: 'attempt',
        payload: {
          puzzleId: pick.puzzle.id, theme: pick.theme, phase: pick.phase, level: pick.level, slot: pick.slot,
          sessionId: ctx.id, reuse: pick.reuse, calcMode, timeMs: clock.current.ms, calcMs: calcMs.current,
          success, wrongMoveIdx: success ? null : Math.floor((game.current.ply - 1) / 2),
          puzzleRating: pick.puzzle.rating, len: pick.puzzle.len, v: pick.puzzle.v,
          userRatingBefore: Math.round(pick.userRating), tzOffset: tzOffsetNow(), setId: pick.setId, cycle: pick.cycle,
        },
      },
      [pick.puzzle],
    );
    attemptId.current = e.id;
    if (pick.slot === 'review' || pick.slot === 'themeError') ctx.reviewMs += clock.current.ms;
    if (pick.slot === 'warmup') ctx.warmupMs += clock.current.ms;
    if (calcMode && typed.trim()) setGrade(gradeLine(pick.puzzle.fen, pick.puzzle.moves, typed));
    setStage(success ? 'review' : pick.level === 'N' || pick.level === 'W' ? 'review' : 'diagnose');
  };

  const onMove = (from: Key, to: Key, role?: Role) => {
    const g = game.current;
    const piece = g.pos.board.get(parseSquare(from)!);
    const rank = to[1];
    if (!role && piece?.role === 'pawn' && (rank === '8' || rank === '1')) {
      setPromo({ from, to });
      return;
    }
    const res = playUser(g, asNormal(parseSquare(from)!, parseSquare(to)!, role));
    setFen(fenOf(g));
    setLastMove([from, to]);
    if (res === 'wrong') return void finish(false);
    if (res === 'solved') return void finish(true);
    clock.current.pause();
    setTimeout(() => {
      const m = playOpponent(g);
      if (m) setLastMove(chessgroundMove(m) as Key[]);
      setFen(fenOf(g));
      clock.current.start();
    }, 350);
  };

  const config = useMemo<Config>(() => {
    const g = game.current;
    const playable = stage === 'play' && g.pos.turn === g.player && !promo;
    return {
      fen,
      orientation,
      turnColor: g.pos.turn,
      lastMove,
      check: g.pos.isCheck(),
      viewOnly: false,
      movable: {
        free: false,
        color: playable ? g.player : undefined,
        dests: playable ? (chessgroundDests(g.pos) as Map<Key, Key[]>) : new Map(),
        showDests: true,
        events: { after: (o: Key, d: Key) => onMove(o, d) },
      },
      premovable: { enabled: false },
      animation: { enabled: true, duration: 200 },
    };
  }, [fen, stage, promo, lastMove]);

  const th = themeByKey(pick.theme);
  const secs = (clock.current.ms / 1000).toFixed(0);
  void tick;

  return (
    <div class="train">
      <header class="train-head">
        <button class="ghost" onClick={onExit} aria-label="Sair">✕</button>
        <div>
          <strong>{pick.phase === 'simulation' || pick.phase === 'placement' ? PHASE_LABEL[pick.phase] : themeName(pick.theme)}</strong>
          <div class="muted small">
            {PHASE_LABEL[pick.phase]} {SLOT_LABEL[pick.slot] && `· ${SLOT_LABEL[pick.slot]}`}
            {pick.cycle ? ` · ciclo ${pick.cycle}` : ''}
          </div>
        </div>
        <div class="clock">{secs}s</div>
      </header>

      <div class="turn muted small">{orientation === 'white' ? 'Brancas' : 'Pretas'} jogam</div>

      <div class={`board-area ${stage === 'calc' ? 'locked' : ''}`} hidden={stage === 'review' && result === false}>
        <Board config={config} onApi={(a) => (api.current = a)} />
        {promo && (
          <div class="promo">
            {(['queen', 'knight', 'rook', 'bishop'] as Role[]).map((r) => (
              <button onClick={() => { const p = promo; setPromo(null); onMove(p.from, p.to, r); }}>
                {{ queen: 'Dama', knight: 'Cavalo', rook: 'Torre', bishop: 'Bispo' }[r as string]}
              </button>
            ))}
          </div>
        )}
      </div>

      {showReminder && stage !== 'review' && stage !== 'diagnose' && (
        <div class="reminder">Xeques · Capturas · Ameaças</div>
      )}

      {stage === 'calc' && (
        <div class="card">
          <p>Calcule a linha inteira antes de mover.</p>
          <input
            placeholder="Opcional: digite a linha em SAN (ex.: Nc7+ Kd7 Nxa8)"
            value={typed}
            onInput={(e) => setTyped((e.target as HTMLInputElement).value)}
          />
          <button class="primary" onClick={() => { calcMs.current = clock.current.ms; setStage('play'); }}>
            Calculei a linha
          </button>
        </div>
      )}

      {stage === 'diagnose' && (
        <div class="card">
          <h3 class="bad">Errou. O que aconteceu?</h3>
          <div class="grid2">
            {CATEGORIES.map(([key, label, hint]) => (
              <button
                onClick={async () => {
                  await store.emit({ type: 'errorTagged', payload: { attemptId: attemptId.current!, category: key } });
                  setStage('review');
                }}
              >
                <strong>{label}</strong>
                <span class="small muted">{hint}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {stage === 'review' && (
        <Review pick={pick} success={!!result} grade={grade} preconditions={th?.preconditions} onNext={onDone} />
      )}
    </div>
  );
}

function Review({ pick, success, grade, preconditions, onNext }: {
  pick: Pick; success: boolean; grade: string | null; preconditions?: string; onNext: () => void;
}) {
  const sans = useMemo(() => solutionSan(pick.puzzle.fen, pick.puzzle.moves), [pick.puzzle.id]);
  const [step, setStep] = useState(0);
  const [excluded, setExcluded] = useState(false);
  const replay = useMemo(() => {
    const g = startGame(pick.puzzle.fen, pick.puzzle.moves);
    for (let i = 1; i <= step; i++) g.pos.play(g.solution[i]);
    return { fen: fenOf(g), last: step ? (chessgroundMove(g.solution[step]) as Key[]) : (chessgroundMove(g.solution[0]) as Key[]), g };
  }, [step]);
  const g0 = startGame(pick.puzzle.fen, pick.puzzle.moves);

  return (
    <div class="card">
      <h3 class={success ? 'good' : 'bad'}>{success ? 'Correto!' : 'Solução'}</h3>
      {grade && <p class="small">Linha digitada: <strong>{{ complete: 'completa', partial: 'parcial', wrong: 'errada' }[grade]}</strong></p>}
      {!success && (
        <>
          <div class="solution-board">
            <Board config={{ fen: replay.fen, orientation: g0.player, viewOnly: true, lastMove: replay.last, coordinates: false }} />
          </div>
          <div class="row">
            <button disabled={step === 0} onClick={() => setStep(step - 1)}>◀</button>
            <span class="moves">
              {sans.map((san, i) => (
                <span class={i < step ? 'played' : ''}>{san} </span>
              ))}
            </span>
            <button disabled={step >= sans.length} onClick={() => setStep(step + 1)}>▶</button>
          </div>
        </>
      )}
      {success && <p class="moves">{sans.join(' ')}</p>}
      {preconditions && !success && (
        <p class="small"><strong>Pré-condições:</strong> {preconditions}</p>
      )}
      <p class="small muted">
        Puzzle {pick.puzzle.id} · rating {pick.puzzle.rating} ·{' '}
        <a href={lichessAnalysisUrl(pick.puzzle.fen)} target="_blank" rel="noopener">analisar no Lichess</a>
        {' · '}
        <a href={`https://lichess.org/training/${pick.puzzle.id}`} target="_blank" rel="noopener">puzzle</a>
      </p>
      <div class="row">
        <button class="primary" onClick={onNext}>Próximo</button>
        {pick.theme !== 'mix' && (
          <button
            disabled={excluded}
            onClick={async () => {
              await store.emit({ type: 'puzzleExcluded', payload: { puzzleId: pick.puzzle.id, reason: 'tema não corresponde' } });
              setExcluded(true);
            }}
          >
            {excluded ? 'Excluído' : 'Tema não corresponde'}
          </button>
        )}
      </div>
    </div>
  );
}

