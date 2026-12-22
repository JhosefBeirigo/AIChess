// Tela de treino e pós-erro (§3.3, §3.4).
import type { Api } from 'chessground/api';
import { uuid } from '../core/uuid';
import type { Config } from 'chessground/config';
import type { Key } from 'chessground/types';
import { chessgroundDests, chessgroundMove } from 'chessops/compat';
import { makeSquare, parseSquare } from 'chessops/util';
import { makeFen } from 'chessops/fen';
import { makeSan } from 'chessops/san';
import type { Move } from 'chessops/types';
import type { Role } from 'chessops/types';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { themeByKey, themeName } from '../core/curriculum';
import { placementResult } from '../core/selector';
import { backlogTooBig, next, pauseDays, today, type Next, type Pick, type SessionCtx } from '../core/selector';
import { applyCalculatedLine, asNormal, fenOf, lichessAnalysisUrl, playOpponent, playUser, solutionSan, startGame, type CalcResult, type PuzzleGame } from '../core/play';
import { cutFor, tzOffsetNow } from '../core/rules';
import type { AttemptPayload, ErrorCategory } from '../core/types';
import { store, useStore } from '../store';
import { Board, CgPiece, TurnBadge } from './Board';
import { CYCLES, INTROS } from '../content/themes';
import { cyclePlan, MAX_CYCLES } from '../core/woodpecker';
import type { Woodpecker } from '../core/fold';
import { CycleStatus, fmtMs } from './woodpecker';
import { playSound } from './sound';
import { getPrefs } from './prefs';
import { CutCard } from './screens';
import { IntroGate, SolutionStepper } from './learn';
import { pendingIntro } from '../core/fold';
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
    id: uuid(), startTs: now, now, tzOffset: tz, ceilingMs, reviewMs: 0, warmupMs: 0,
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

/** Resumo de uma sessão a partir do log: tentativas, acertos e acertos rápidos. */
function sessionStats(sessionId: string) {
  const s = store.state;
  const cutMs = s.progress?.start.cutMs ?? (s.settings.cutMs as number | undefined) ?? 20_000;
  const atts = store.events.filter((e) => e.type === 'attempt' && (e.payload as AttemptPayload).sessionId === sessionId).map((e) => e.payload as AttemptPayload);
  const right = atts.filter((a) => a.success && !a.hint);
  const fast = right.filter((a) => a.timeMs < cutFor(a.len, cutMs)).length;
  return { n: atts.length, right: right.length, fast, cutMs };
}

function SessionSummary({ id, startR }: { id: string; startR: number }) {
  const st = sessionStats(id);
  if (!st.n) return null;
  const dR = Math.round(store.state.R - startR);
  return (
    <p>
      {st.n} puzzles · {st.right} acertos ({Math.round((st.right / st.n) * 100)}%) · {st.fast} rápidos (até {st.cutMs / 1000}s)
      {dR ? ` · rating ${dR > 0 ? '+' : ''}${dR}` : ''}
    </p>
  );
}

const DONE_TEXT: Record<string, string> = {
  ceiling: 'Teto da sessão atingido.',
  quota: 'Cota do dia cumprida.',
  reviewOnly: 'Revisões concluídas.',
  woodpeckerRest: 'Folga do Woodpecker: o descanso entre ciclos faz parte do método.',
  extraLimit: 'Limite de 20 extras por dia atingido.',
  empty: 'Não há mais puzzles disponíveis para esta etapa agora.',
};

export function Train({ onExit }: { onExit: () => void }) {
  useEffect(() => {
    store.training = true;
    // celular: a tela não apaga no meio de um puzzle (Screen Wake Lock, Firefox 126+)
    let lock: WakeLockSentinel | null = null;
    let disposed = false;
    const acquire = () => {
      if (document.visibilityState !== 'visible') return;
      navigator.wakeLock
        ?.request('screen')
        .then((l) => {
          if (disposed) void l.release(); // a sessão fechou antes da trava chegar
          else lock = l;
        })
        .catch(() => {});
    };
    acquire();
    document.addEventListener('visibilitychange', acquire);
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', acquire);
      lock?.release().catch(() => {});
      // ao sair da sessão (botão ✕, "Voltar" ou o "voltar" do Android), sincroniza em segundo plano
      store.training = false;
      store.sync().catch(() => {});
    };
  }, []);
  const st = useStore();
  const [ctxValue] = useState<SessionCtx>(newCtx);
  const ctx = { current: ctxValue };
  const [cur, setCur] = useState<Next | null>(null);
  const [count, setCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [intro, setIntro] = useState<string | null>(null);
  const [placed, setPlaced] = useState<{ R: number; right: number; n: number } | null>(null);
  // rating no início (ou logo após o nivelamento): base da variação no resumo
  const [startR, setStartR] = useState(() => store.state.R);
  // puzzles errados nesta sessão (para o treino livre no fim) e o treino livre em andamento
  const missed = useRef<Pick[]>([]);
  const [practice, setPractice] = useState<{ list: Pick[]; i: number } | null>(null);
  // conjunto Woodpecker encerrado nesta sessão: mostra o resultado antes de seguir o currículo
  const [wpSet] = useState(() => store.state.woodpecker?.setId ?? null);
  const [finished, setFinished] = useState<Woodpecker | null>(null);
  const finishedShown = useRef(false);
  // confirmação antes de sair com um puzzle em andamento (✕ ou "voltar" do Android)
  const [confirmExit, setConfirmExit] = useState(false);
  const requestExit = () => (store.puzzleActive ? setConfirmExit(true) : onExit());
  useEffect(() => {
    // "voltar" do Android: abre a pergunta; com ela aberta, fecha (continua resolvendo)
    const ask = () => setConfirmExit((open) => !open);
    addEventListener('aichess:exit-request', ask);
    return () => removeEventListener('aichess:exit-request', ask);
  }, []);

  // "continuar" vale para a etapa em que foi aceito: troca de tema ou bloco volta a oferecer a parada
  const resetContinue = () => { ctx.current.continueExtra = false; ctx.current.continueCycle = false; };
  const advance = async () => {
    setCur(null);
    setError(null);
    try {
      const s = store.state;
      if (!s.ratingKnown && s.placement.length >= 20) {
        const R = placementResult(s);
        await store.emit({ type: 'placementDone', payload: { R } });
        // mostra o resultado do nivelamento antes de seguir
        return setPlaced({ R: Math.round(R), right: s.placement.filter((a) => a.success).length, n: s.placement.length });
      }
      // tema novo (ou Woodpecker/Simulação) começa pela apresentação
      await store.runAuto();
      const done = store.state.woodpeckerDone.find((w) => w.setId === wpSet);
      if (done && !finishedShown.current) {
        finishedShown.current = true;
        return setFinished(done);
      }
      // revisões vencidas vêm antes da apresentação do tema novo
      const n = await resolveNext(ctx.current);
      const isReview = n.kind === 'puzzle' && (n.slot === 'review' || n.slot === 'warmup');
      const key = pendingIntro(store.state);
      if (key && !isReview) return setIntro(key);
      setCur(n);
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
  if (practice) {
    const p = practice.list[practice.i];
    if (p)
      return (
        <>
          {confirmExit && <ConfirmExit onStay={() => setConfirmExit(false)} onLeave={onExit} />}
          <PuzzleView
            key={`treino-${practice.i}`}
            pick={p}
            ctx={ctx.current}
            practice
            onDone={() => setPractice({ ...practice, i: practice.i + 1 })}
            onExit={requestExit}
          />
        </>
      );
    return (
      <div class="card">
        <h2>Treino livre concluído</h2>
        <p>Você refez os {practice.list.length} puzzles que tinha errado. {practice.list.every((p) => p.level === 'W') ? 'No Woodpecker, eles voltam no próximo ciclo.' : 'Eles também voltam nas revisões, nos próximos dias.'}</p>
        <button class="primary" onClick={() => setPractice(null)}>Voltar</button>
      </div>
    );
  }
  // treino livre com os erros desta sessão (não conta para nada)
  const repeat = missed.current.length > 0 && (
    <button onClick={() => setPractice({ list: [...missed.current], i: 0 })}>
      Refazer os {missed.current.length} que errei (treino livre, não conta)
    </button>
  );
  if (placed)
    return (
      <div class="card train">
        <h2>Nivelamento concluído</h2>
        <p>Você acertou <strong>{placed.right} de {placed.n}</strong>. Seu rating inicial ficou em <strong>{placed.R}</strong>.</p>
        <p class="small muted">Ele se ajusta sozinho conforme você treina: só a primeira tentativa em cada puzzle novo conta.</p>
        <div class="row">
          <button class="primary" data-primary onClick={() => { setPlaced(null); setStartR(store.state.R); advance(); }}>Continuar</button>
          <button onClick={onExit}>Sair</button>
        </div>
      </div>
    );
  if (finished)
    return (
      <div class="card">
        <h2>Woodpecker do Bloco {finished.block} concluído</h2>
        <p>
          {finished.cycles.length < MAX_CYCLES
            ? `Você resolveu o conjunto inteiro num único dia, no ciclo ${finished.cycles.length}: o reconhecimento ficou automático.`
            : `Você completou os ${MAX_CYCLES} ciclos.`}
        </p>
        <p class="small">
          Do ciclo 1 ao {finished.cycles.length}: {fmtMs(finished.cycles[0].totalMs)} → {fmtMs(finished.cycles.at(-1)!.totalMs)}, acerto{' '}
          {Math.round((finished.cycles[0].correct / finished.puzzles.length) * 100)}% → {Math.round((finished.cycles.at(-1)!.correct / finished.puzzles.length) * 100)}%.
          O registro completo fica na aba Woodpecker.
        </p>
        <div class="row">
          <button class="primary" data-primary onClick={() => { setFinished(null); resetContinue(); advance(); }}>
            {finished.block >= 4 ? 'Seguir para a Simulação' : 'Seguir para o próximo bloco'}
          </button>
          <button onClick={onExit}>Sair</button>
        </div>
      </div>
    );
  if (intro) return <IntroGate introKey={intro} onStart={() => { setIntro(null); resetContinue(); advance(); }} onExit={onExit} />;
  if (!cur) return <div class="center muted">Carregando…</div>;
  if (cur.kind === 'offerExtra' && st.state.woodpecker)
    return (
      <div class="card">
        <h2>Meta de hoje cumprida</h2>
        <SessionSummary id={ctx.current.id} startR={startR} />
        <CycleStatus w={st.state.woodpecker} />
        <p class="small">Pode parar aqui, ou continuar e adiantar o ciclo: terminar antes do prazo é permitido.</p>
        <div class="row">
          <button class="primary" onClick={() => { ctx.current.continueCycle = true; advance(); }}>Continuar o ciclo</button>
          <button onClick={onExit}>Encerrar</button>
        </div>
        {repeat}
      </div>
    );
  if (cur.kind === 'offerExtra')
    return (
      <div class="card">
        <h2>Cota do dia cumprida</h2>
        <SessionSummary id={ctx.current.id} startR={startR} />
        <p>Você pode continuar com até 20 puzzles a mais hoje (contam para a métrica, não para os dias).</p>
        <div class="row">
          <button class="primary" onClick={() => { ctx.current.continueExtra = true; advance(); }}>Continuar</button>
          <button onClick={onExit}>Encerrar</button>
        </div>
        {repeat}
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
        {cur.kind === 'done' && cur.reason === 'woodpeckerRest' && st.state.woodpecker && <CycleStatus w={st.state.woodpecker} />}
        {sessionStats(ctx.current.id).n ? <SessionSummary id={ctx.current.id} startR={startR} /> : <p class="muted">{count} puzzles nesta sessão.</p>}
        <div class="row">
          <button class="primary" onClick={onExit}>Voltar</button>
          {repeat}
        </div>
      </div>
    );

  const pick = cur;
  return (
    <>
      {confirmExit && <ConfirmExit onStay={() => setConfirmExit(false)} onLeave={onExit} />}
      <PuzzleView
        key={`${cur.puzzle.id}-${count}`}
        pick={cur}
        ctx={ctx.current}
        onDone={() => { setCount((c) => c + 1); advance(); }}
        onExit={requestExit}
        onResult={(solved) => { if (!solved && !missed.current.some((m) => m.puzzle.id === pick.puzzle.id)) missed.current.push(pick); }}
      />
    </>
  );
}

/** Linha do cabeçalho no Woodpecker; `named`: o título é o tema, então a linha diz "Woodpecker". */
function WoodpeckerHead({ cycle, named }: { cycle: number; named: boolean }) {
  const w = useStore().state.woodpecker;
  const plan = w ? cyclePlan(w, today({ now: Date.now(), tzOffset: tzOffsetNow() } as SessionCtx)) : null;
  return (
    <>
      {`${named ? 'Woodpecker · ' : ''}ciclo ${cycle} de ${MAX_CYCLES} · ${CYCLES[cycle - 1].name}`}
      {plan && ` · hoje ${plan.doneToday}/${plan.dailyGoal}`}
    </>
  );
}

function ConfirmExit({ onStay, onLeave }: { onStay: () => void; onLeave: () => void }) {
  const stay = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    stay.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onStay();
      }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);
  return (
    <div class="modal-backdrop" onClick={onStay}>
      <div class="card modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <h3>Sair da sessão?</h3>
        <p>O puzzle em andamento será descartado: não conta nem como erro nem como acerto.</p>
        <div class="row">
          <button class="primary" ref={stay} onClick={onStay}>Continuar resolvendo</button>
          <button onClick={onLeave}>Sair</button>
        </div>
      </div>
    </div>
  );
}

type Stage = 'calc' | 'play' | 'diagnose' | 'review';

function PuzzleView({ pick, ctx, onDone, onExit, practice = false, onResult }: {
  pick: Pick; ctx: SessionCtx; onDone: () => void; onExit: () => void;
  /** treino livre: nada é gravado */
  practice?: boolean;
  /** resultado gravado (acerto sem dica = true) */
  onResult?: (solved: boolean) => void;
}) {
  const s = useStore().state;
  const [gameValue] = useState<PuzzleGame>(() => startGame(pick.puzzle.fen, pick.puzzle.moves));
  const [clockValue] = useState(() => new Clock());
  const game = useRef(gameValue);
  const clock = useRef(clockValue);
  const calcMs = useRef(0);
  const api = useRef<Api | null>(null);
  const attemptId = useRef<string | null>(null);
  // evita gravar dois eventos (duplo toque, Enter repetido) enquanto um emit está em andamento
  const busy = useRef(false);
  const mountedAt = useRef(performance.now());
  const calcMode = pick.calcRequired && !practice;
  // dica: casa da peça que deve se mover no lance atual (`hintPly`); usar dica marca a tentativa
  const [hintPly, setHintPly] = useState<number | null>(null);
  const hintUsed = useRef(false);
  const [stage, setStage] = useState<Stage>(calcMode ? 'calc' : 'play');
  // modo cálculo: linha jogada no tabuleiro de rascunho (os dois lados)
  const [calcLine, setCalcLine] = useState<Move[]>([]);
  const calcResult = useRef<CalcResult | null>(null);
  const [calcNote, setCalcNote] = useState<string | null>(null);
  const [result, setResult] = useState<boolean | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  // lance errado jogado e o lance certo naquela posição (mostrados no diagnóstico)
  const [wrong, setWrong] = useState<{ played: string; best: string } | null>(null);
  const noteWrong = (m: Move) => {
    const g = game.current;
    const best = g.solution[g.ply];
    try {
      setWrong({ played: makeSan(g.pos, m), best: best ? makeSan(g.pos, best) : '' });
    } catch {
      /* só informativo */
    }
  };
  const lastSuccess = useRef(false);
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

  // PC: atalhos de teclado (Enter = ação principal, 1–4 = diagnóstico, Backspace = desfazer no rascunho)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // tecla segurada não repete a ação, e um Enter duplo em "Próximo" não pula o cálculo do puzzle seguinte
      // diálogo de confirmação aberto: as teclas são dele
      if (document.querySelector('.modal-backdrop')) return;
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || busy.current || performance.now() - mountedAt.current < 400) return;
      // campos de texto ficam com todas as teclas; botão/link focado pelo teclado (Tab) fica com Enter/Espaço.
      // Foco deixado por um clique de mouse (ex.: "Desfazer") não conta: o tabuleiro não tira o foco dele.
      const t = e.target instanceof HTMLElement ? e.target : null;
      if (t?.closest('input, textarea, select, [contenteditable]')) return;
      if (e.key === 'Escape' && promoRef.current) {
        e.preventDefault();
        return setPromo(null);
      }
      if ((e.key === 'Enter' || e.key === ' ') && t?.closest('button, a') && t.matches(':focus-visible')) return;
      // rascunho vazio: "Calculei a linha" fica desativado; o Enter também não faz nada
      if (e.key === 'Enter' && stage === 'calc' && !calcLineLen.current) return;
      const click = (sel: string) => (document.querySelector(sel) as HTMLButtonElement | null)?.click();
      if (e.key === 'Enter') click('.train [data-primary]:not([disabled])');
      else if (stage === 'diagnose' && /^[1-4]$/.test(e.key)) click(`.train [data-diag="${e.key}"]`);
      else if (stage === 'play' && (e.key === 'h' || e.key === 'H')) click('.train [data-hint]:not([disabled])');
      else if (stage === 'calc' && e.key === 'Backspace') setCalcLine((l) => l.slice(0, -1));
      else return;
      e.preventDefault();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [stage]);
  const calcLineLen = useRef(0);
  const promoRef = useRef(false);
  promoRef.current = !!promo;
  calcLineLen.current = calcLine.length;

  const finish = async (success: boolean) => {
    if (busy.current || result !== null) return;
    busy.current = true;
    try {
      await record(success);
      setSaveError(null);
    } catch (err) {
      // falha ao gravar (IndexedDB): permite tentar de novo em vez de travar o puzzle
      setResult(null);
      lastSuccess.current = success;
      setSaveError((err as Error).message || 'erro desconhecido');
    } finally {
      busy.current = false;
    }
  };

  const record = async (success: boolean) => {
    clock.current.pause();
    if (!success) navigator.vibrate?.(120);
    setResult(success);
    if (practice) return setStage('review');
    const e = await store.emit(
      {
        type: 'attempt',
        payload: {
          puzzleId: pick.puzzle.id, theme: pick.theme, phase: pick.phase, level: pick.level, slot: pick.slot,
          sessionId: ctx.id, reuse: pick.reuse, calcMode, timeMs: clock.current.ms, calcMs: calcMs.current,
          calcGrade: calcResult.current?.grade,
          success, hint: hintUsed.current || undefined, wrongMoveIdx: success ? null : Math.floor((game.current.ply - 1) / 2),
          puzzleRating: pick.puzzle.rating, len: pick.puzzle.len, v: pick.puzzle.v,
          userRatingBefore: Math.round(pick.userRating), tzOffset: tzOffsetNow(), setId: pick.setId, cycle: pick.cycle,
        },
      },
      [pick.puzzle],
    );
    attemptId.current = e.id;
    onResult?.(success && !hintUsed.current);
    if (pick.slot === 'review' || pick.slot === 'themeError') ctx.reviewMs += clock.current.ms;
    if (pick.slot === 'warmup') ctx.warmupMs += clock.current.ms;
    setStage(success ? 'review' : pick.level === 'N' || pick.level === 'W' ? 'review' : 'diagnose');
  };

  /** Posição do rascunho: a posição jogável + os lances calculados. */
  const calcPos = useMemo(() => {
    const pos = game.current.pos.clone();
    calcLine.forEach((m) => pos.play(m));
    return pos;
  }, [calcLine]);

  const submitCalc = () => {
    if (busy.current || stage !== 'calc') return;
    calcMs.current = clock.current.ms;
    const g = game.current;
    const r = applyCalculatedLine(g, calcLine);
    calcResult.current = r;
    setFen(fenOf(g));
    if (r.lastMove) setLastMove(chessgroundMove(r.lastMove) as Key[]);
    // o jogo já avançou: sai do rascunho antes de gravar (se a gravação falhar, o "Tentar de novo" não reaplica a linha)
    // a linha inteira é aplicada de uma vez: um som neutro de lance basta (sem captura/xeque)
    playSound(r.outcome === 'wrong' ? 'wrong' : r.outcome === 'solved' ? 'correct' : 'move');
    if (r.outcome === 'wrong' || r.outcome === 'solved') {
      if (r.outcome === 'wrong') noteWrong(calcLine[r.applied]);
      setStage('play');
      return void finish(r.outcome === 'solved');
    }
    setCalcNote(
      r.miss
        ? `Seus lances estavam certos, mas a defesa foi outra: você esperava ${r.miss.predicted}, e o adversário jogou ${r.miss.actual}. Continue daqui.`
        : 'Sua linha foi aplicada até onde você calculou. Continue daqui.',
    );
    setStage('play');
  };

  const onMove = (from: Key, to: Key, role?: Role) => {
    const g = game.current;
    const pos = stage === 'calc' ? calcPos : g.pos;
    const piece = pos.board.get(parseSquare(from)!);
    const rank = to[1];
    if (!role && piece?.role === 'pawn' && (rank === '8' || rank === '1')) {
      setPromo({ from, to });
      return;
    }
    if (stage === 'calc') {
      const m = asNormal(parseSquare(from)!, parseSquare(to)!, role);
      playSound(moveSound(calcPos, m));
      setCalcLine((l) => [...l, m]);
      return;
    }
    const move = asNormal(parseSquare(from)!, parseSquare(to)!, role);
    const sound = moveSound(g.pos, move);
    const res = playUser(g, move);
    playSound(res === 'wrong' ? 'wrong' : res === 'solved' ? 'correct' : sound);
    if (res === 'wrong') noteWrong(move);
    setFen(fenOf(g));
    setLastMove([from, to]);
    if (res === 'wrong') return void finish(false);
    if (res === 'solved') return void finish(true);
    clock.current.pause();
    setTimeout(() => {
      const next = g.solution[g.ply];
      if (next && g.pos.turn !== g.player) playSound(moveSound(g.pos, next));
      const m = playOpponent(g);
      if (m) setLastMove(chessgroundMove(m) as Key[]);
      setFen(fenOf(g));
      clock.current.start();
    }, 350);
  };

  const config = useMemo<Config>(() => {
    const g = game.current;
    if (stage === 'calc') {
      const last = calcLine.at(-1);
      return {
        fen: makeFen(calcPos.toSetup()),
        orientation,
        turnColor: calcPos.turn,
        lastMove: last ? (chessgroundMove(last) as Key[]) : lastMove,
        check: calcPos.isCheck(),
        viewOnly: false,
        movable: {
          free: false,
          color: promo || calcPos.isEnd() ? undefined : calcPos.turn,
          dests: promo ? new Map() : (chessgroundDests(calcPos) as Map<Key, Key[]>),
          showDests: true,
          events: { after: (o: Key, d: Key) => onMove(o, d) },
        },
        premovable: { enabled: false },
        animation: { enabled: true, duration: 150 },
      };
    }
    const playable = stage === 'play' && g.pos.turn === g.player && !promo && !saveError;
    const hm = playable && hintPly === g.ply ? g.solution[g.ply] : undefined;
    const hintShapes = hm && 'from' in hm ? [{ orig: makeSquare(hm.from) as Key, brush: 'yellow' }] : [];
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
      drawable: { autoShapes: hintShapes },
    };
  }, [fen, stage, promo, lastMove, calcPos, saveError, hintPly]);

  const th = themeByKey(pick.theme);
  const [placementNo] = useState(() => store.state.placement.length + 1);
  // puzzle em andamento: sair pede confirmação (Train e o "voltar" do Android leem esta marca)
  useEffect(() => {
    store.puzzleActive = !practice && result === null && (stage === 'play' || stage === 'calc');
  }, [stage, result]);
  useEffect(() => () => void (store.puzzleActive = false), []);
  const canHint = stage === 'play' && result === null && !saveError && !promo && pick.phase !== 'placement' && game.current.pos.turn === game.current.player;
  // depois de um erro, a solução aparece no tabuleiro principal (diagnóstico e revisão)
  const showSolution = result === false && (stage === 'diagnose' || stage === 'review');
  // PC: dicas do tema no painel ao lado (não na Simulação/treino misto, que escondem o tema)
  const tips = ['immersion', 'deepening', 'consolidation'].includes(pick.phase) && pick.slot !== 'mix' ? INTROS[pick.theme]?.recognize : undefined;
  const secs = (clock.current.ms / 1000).toFixed(0);
  void tick;

  return (
    <div class="train">
      <header class="train-head">
        <button class="ghost" onClick={onExit} aria-label="Sair">✕</button>
        <div>
          {/* Simulação e Woodpecker embaralhado (ciclo 2+) escondem o tema: a pista enfraqueceria o reconhecimento */}
          <strong>{pick.phase === 'simulation' || pick.phase === 'placement' || (pick.cycle ?? 1) > 1 ? PHASE_LABEL[pick.phase] : themeName(pick.theme)}</strong>
          <div class="muted small">
            {pick.phase === 'placement'
              ? `Puzzle ${Math.min(20, placementNo)} de 20`
              : pick.cycle
                ? <WoodpeckerHead cycle={pick.cycle} named={pick.cycle === 1} />
                : <>{PHASE_LABEL[pick.phase]} {SLOT_LABEL[pick.slot] && `· ${SLOT_LABEL[pick.slot]}`}</>}
          </div>
        </div>
        <div class="clock">{secs}s</div>
      </header>

      <div class="train-body">
      <div class="board-col">
      {stage === 'calc' && calcPos.turn !== orientation && !calcPos.isEnd() ? (
        <TurnBadge color={calcPos.turn}>Vez das <strong>{calcPos.turn === 'white' ? 'Brancas' : 'Pretas'}</strong> (resposta)</TurnBadge>
      ) : (
        <TurnBadge color={orientation} />
      )}
      {showSolution && <SolutionStepper puzzle={pick.puzzle} keys main />}
      <div class={`board-area ${stage === 'calc' ? 'sandbox' : ''}`} hidden={showSolution}>
        <Board config={config} onApi={(a) => (api.current = a)} />
        {promo && (() => {
          // escolha da promoção sobre a própria casa, em coluna para dentro do tabuleiro (como no Lichess)
          const file = promo.to.charCodeAt(0) - 97;
          const rank = +promo.to[1];
          const col = orientation === 'white' ? file : 7 - file;
          const row = orientation === 'white' ? 8 - rank : rank - 1;
          const dir = row === 0 ? 1 : -1;
          const color = rank === 8 ? 'white' : 'black';
          return (
            <div class="promo" onClick={() => setPromo(null)}>
              {(['queen', 'knight', 'rook', 'bishop'] as Role[]).map((r, i) => (
                <button
                  class="promo-square"
                  aria-label={{ queen: 'Dama', knight: 'Cavalo', rook: 'Torre', bishop: 'Bispo' }[r as string]}
                  style={{ left: `${col * 12.5}%`, top: `${(row + i * dir) * 12.5}%` }}
                  onClick={(e) => { e.stopPropagation(); const p = promo; setPromo(null); onMove(p.from, p.to, r); }}
                >
                  <span class="cg-wrap promo-piece"><CgPiece class={`${r} ${color}`} /></span>
                </button>
              ))}
            </div>
          );
        })()}
      </div>

      {showReminder && stage !== 'review' && stage !== 'diagnose' && (
        <div class="reminder">Xeques · Capturas · Ameaças</div>
      )}
      </div>
      <div class="side-col">

      {tips && (stage === 'play' || stage === 'calc') && (
        <div class="card desktop-block small">
          <h3>Como reconhecer</h3>
          <ul class="tips">{tips.map((x) => <li>{x}</li>)}</ul>
          <p class="muted">Antes de mover: Xeques · Capturas · Ameaças, dos dois lados.</p>
        </div>
      )}

      {stage === 'calc' && (
        <div class="card">
          <p><strong>Calcule a linha</strong> movendo as peças dos dois lados: o seu lance, a resposta que você espera do adversário, o seu próximo lance…</p>
          <p class="moves small">
            {calcLine.length ? sanLine(game.current, calcLine) : <span class="muted">Nenhum lance ainda.</span>}
          </p>
          <div class="row">
            <button disabled={!calcLine.length} onClick={() => setCalcLine((l) => l.slice(0, -1))}>Desfazer</button>
            <button disabled={!calcLine.length} onClick={() => setCalcLine([])}>Recomeçar</button>
            <button class="primary" data-primary disabled={!calcLine.length} onClick={submitCalc}>Calculei a linha</button>
          </div>
          <p class="small muted">Só os seus lances decidem o acerto. Prever outra defesa não reprova: a linha para ali e você continua.</p>
        </div>
      )}

      {practice && result === null && <div class="card notice small">Treino livre: refazendo um puzzle que você errou. Nada é gravado.</div>}
      {canHint && (
        <div class="row hint-row">
          <button data-hint disabled={hintPly === game.current.ply} onClick={() => { hintUsed.current = true; setHintPly(game.current.ply); }}>
            Dica <kbd class="desktop-only">H</kbd>
          </button>
          <span class="small muted">{hintUsed.current ? 'Com dica, este puzzle não conta e volta para revisão.' : 'Mostra a peça que deve se mover. Com dica, o puzzle não conta.'}</span>
        </div>
      )}

      {calcNote && stage === 'play' && <div class="card notice small">{calcNote}</div>}
      {saveError && (
        <div class="card bad small">
          Não foi possível salvar a tentativa ({saveError}).{' '}
          <button onClick={() => finish(lastSuccess.current)}>Tentar de novo</button>
        </div>
      )}

      {stage === 'diagnose' && (
        <div class="card">
          <h3 class="bad">Errou. O que aconteceu?</h3>
          {wrong && (
            <p class="small">Você jogou <strong>{wrong.played}</strong>{wrong.best && <>; o lance certo era <strong>{wrong.best}</strong></>}. Veja a solução no tabuleiro.</p>
          )}
          <div class="grid2">
            {CATEGORIES.map(([key, label, hint], i) => (
              <button
                data-diag={i + 1}
                onClick={async () => {
                  if (busy.current) return;
                  busy.current = true;
                  try {
                    await store.emit({ type: 'errorTagged', payload: { attemptId: attemptId.current!, category: key } });
                    setStage('review');
                  } finally {
                    busy.current = false;
                  }
                }}
              >
                <strong>{label} <kbd class="desktop-only">{i + 1}</kbd></strong>
                <span class="small muted">{hint}</span>
              </button>
            ))}
          </div>
          <button class="ghost small" onClick={() => setStage('review')}>Pular (não sei dizer)</button>
        </div>
      )}

      {stage === 'review' && (
        <Review
          pick={pick} success={!!result} grade={calcResult.current?.grade ?? null} preconditions={th?.preconditions} onNext={onDone}
          practice={practice} hinted={hintUsed.current}
          slow={!!result && clock.current.ms >= cutFor(pick.puzzle.len, s.progress?.start.cutMs ?? (s.settings.cutMs as number | undefined) ?? 20_000)}
          timeMs={clock.current.ms}
        />
      )}
      </div>
      </div>
    </div>
  );
}

function Review({ pick, success, grade, preconditions, onNext, slow, timeMs, practice, hinted }: {
  pick: Pick; success: boolean; grade: string | null; preconditions?: string; onNext: () => void; slow: boolean; timeMs: number;
  practice: boolean; hinted: boolean;
}) {
  const sans = useMemo(() => solutionSan(pick.puzzle.fen, pick.puzzle.moves), [pick.puzzle.id]);
  const [excluded, setExcluded] = useState(false);
  const busyEx = useRef(false);
  // opção "avançar sozinho após acertar" (preferência do aparelho); qualquer toque ou tecla cancela
  const [autoNext, setAutoNext] = useState(() => success && !hinted && getPrefs().autoNext);
  useEffect(() => {
    if (!autoNext) return;
    const t = setTimeout(onNext, 1500);
    const cancel = (e: Event) => {
      if (e.target instanceof HTMLElement && e.target.closest('[data-primary]')) return;
      setAutoNext(false);
    };
    document.addEventListener('pointerdown', cancel, true);
    document.addEventListener('keydown', cancel, true);
    return () => {
      clearTimeout(t);
      document.removeEventListener('pointerdown', cancel, true);
      document.removeEventListener('keydown', cancel, true);
    };
  }, [autoNext]);
  return (
    <div class="card">
      <h3 class={success ? 'good' : 'bad'}>{success ? 'Correto!' : 'Solução'}</h3>
      {grade && <p class="small">Cálculo: <strong>{{ complete: 'linha completa', partial: 'parcial', wrong: 'lance errado' }[grade]}</strong></p>}
      {success && <p class="moves">{sans.join(' ')}</p>}
      {success && hinted && !practice && (
        <p class="small notice-text">
          Certo, com dica: não conta para a métrica nem para o rating{pick.level === 'W' ? ' (no Woodpecker, conta como erro do ciclo)' : ', e volta para revisão'}.
        </p>
      )}
      {practice && <p class="small muted">Treino livre: nada foi gravado.</p>}
      {autoNext && <p class="small muted">Indo para o próximo… (toque em qualquer lugar para ficar aqui)</p>}
      {slow && (
        <p class="small notice-text">Certo, mas em {Math.round(timeMs / 1000)}s: acima do corte de tempo, então não conta como rápido na métrica.</p>
      )}
      {preconditions && !success && (
        <p class="small"><strong>Quando funciona:</strong> {preconditions}</p>
      )}
      <p class="small muted">
        Puzzle {pick.puzzle.id} · rating {pick.puzzle.rating} ·{' '}
        <a href={lichessAnalysisUrl(pick.puzzle.fen)} target="_blank" rel="noopener">analisar no Lichess</a>
        {' · '}
        <a href={`https://lichess.org/training/${pick.puzzle.id}`} target="_blank" rel="noopener">puzzle</a>
      </p>
      <div class="row">
        <button class="primary" data-primary onClick={onNext}>Próximo <kbd class="desktop-only">Enter</kbd></button>
        {pick.theme !== 'mix' && !practice && (
          <button
            onClick={async () => {
              if (busyEx.current) return;
              busyEx.current = true;
              try {
                await store.emit({ type: 'puzzleExcluded', payload: { puzzleId: pick.puzzle.id, reason: 'tema não corresponde', undo: excluded || undefined } });
                setExcluded(!excluded);
              } finally {
                busyEx.current = false;
              }
            }}
          >
            {excluded ? 'Desfazer exclusão' : 'Tema não corresponde'}
          </button>
        )}
      </div>
    </div>
  );
}


/** Som do lance: xeque tem prioridade, depois captura. */
function moveSound(pos: PuzzleGame['pos'], m: Move): 'move' | 'capture' | 'check' {
  const after = pos.clone();
  after.play(m);
  return after.isCheck() ? 'check' : isCapture(pos, m) ? 'capture' : 'move';
}

/** Captura (inclui en passant: peão mudando de coluna para casa vazia). */
function isCapture(pos: PuzzleGame['pos'], m: Move): boolean {
  if (!('from' in m)) return false;
  const mover = pos.board.get(m.from);
  const target = pos.board.get(m.to);
  if (target) return !!mover && target.color !== mover.color; // rei sobre a própria torre = roque
  return mover?.role === 'pawn' && (m.from & 7) !== (m.to & 7);
}

/** Linha calculada em SAN numerada, a partir da posição jogável. */
function sanLine(g: PuzzleGame, line: Move[]): string {
  const pos = g.pos.clone();
  let n = pos.fullmoves;
  const out: string[] = [];
  line.forEach((m, i) => {
    const san = makeSan(pos, m);
    if (pos.turn === 'white') out.push(`${n}. ${san}`);
    else out.push(i === 0 ? `${n}... ${san}` : san);
    if (pos.turn === 'black') n++;
    pos.play(m);
  });
  return out.join(' ');
}
