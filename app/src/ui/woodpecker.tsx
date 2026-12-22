// Woodpecker na interface: montagem guiada do conjunto, cronograma dos ciclos, registro por
// ciclo e o quadro "o que estamos fazendo / por quê" de cada etapa (§3.8, §3.9).
import { useEffect, useState } from 'preact/hooks';
import { CYCLES, PHASE_NOW, REST_NOW, SETUP_NOW, SIMULATION_NOW, WOODPECKER_INTRO, type Now } from '../content/themes';
import { THEMES, themeName } from '../core/curriculum';
import { inSimulation, woodpeckerDue, type State, type Woodpecker } from '../core/fold';
import { DAY_MS, dayOf, tzOffsetNow } from '../core/rules';
import { buildWoodpecker, woodpeckerAvailable, WP_SKIP_BELOW } from '../core/selector';
import { uuid } from '../core/uuid';
import {
  clampSize, CYCLE_DAYS, CYCLE1_ACCURACY, cycle1OutOfRange, cycle1Warning, cycleMinutes, cyclePlan, DEFAULT_SEC, estimateSecPerPuzzle, forgotten,
  HOURS_OPTIONS, MAX_CYCLES, FLOOR_SEC, PENALTY_MS, SIZE, suggestSize,
} from '../core/woodpecker';
import { store, useStore } from '../store';

const PHASE: Record<string, string> = { immersion: 'Imersão', deepening: 'Aprofundamento', consolidation: 'Consolidação' };
const pct = (x: number) => `${Math.round(x * 100)}%`;
export const todayNum = () => dayOf(Date.now(), tzOffsetNow());

export const fmtMs = (ms: number) => {
  const total = Math.round(ms / 1000); // arredonda antes de separar: nunca "0min 60s"
  const min = Math.floor(total / 60);
  const h = Math.floor(min / 60);
  return h ? `${h}h${String(min % 60).padStart(2, '0')}` : `${min}min ${String(total % 60).padStart(2, '0')}s`;
};

/** Data (dd/mm) de um dia de calendário do app (virada às 04:00). */
export const fmtDay = (day: number) =>
  new Date(day * DAY_MS + 12 * 3_600_000).toLocaleDateString('pt-BR', { timeZone: 'UTC', day: '2-digit', month: '2-digit' });

/** Em que etapa o usuário está, o que fazer e por quê. */
export function nowInfo(s: State, day = todayNum()): (Now & { label: string }) | null {
  if (!s.ratingKnown) return null;
  const w = s.woodpecker;
  if (w) {
    const plan = cyclePlan(w, day);
    if (plan.restUntil !== null) return { label: `Woodpecker · folga antes do ciclo ${plan.cycle}`, ...REST_NOW };
    const c = CYCLES[plan.cycle - 1];
    return { label: `Woodpecker · ciclo ${plan.cycle}: ${c.name}`, what: c.what, why: c.why };
  }
  const block = !s.progress ? woodpeckerDue(s) : null;
  if (block !== null) return { label: `Bloco ${block} concluído · Woodpecker`, ...SETUP_NOW };
  if (s.progress) return { label: `${PHASE[s.progress.phase]} · ${themeName(s.progress.start.theme)}`, ...PHASE_NOW[s.progress.phase] };
  if (inSimulation(s)) return { label: 'Fase de Simulação', ...SIMULATION_NOW };
  return null;
}

/** `label`: mostra o nome da etapa (desligado quando o card em volta já diz qual é). */
export function NowBox({ s, label = true }: { s: State; label?: boolean }) {
  const info = nowInfo(s);
  if (!info) return null;
  return (
    <div class="now">
      {label && <div class="muted small">{info.label}</div>}
      <p><strong>O que estamos fazendo:</strong> {info.what}</p>
      <p><strong>Por quê:</strong> {info.why}</p>
    </div>
  );
}

/** Resumo do Woodpecker em andamento (tela Hoje e aba Woodpecker). */
export function CycleStatus({ w }: { w: Woodpecker }) {
  const R = useStore().state.R;
  const day = todayNum();
  const plan = cyclePlan(w, day);
  const warn = cycle1Warning(w, R);
  if (plan.restUntil !== null) {
    const last = w.cycles.at(-1)!;
    const wait = plan.restUntil - day;
    return (
      <>
        <p>Ciclo {w.cycles.length} concluído: {fmtMs(last.totalMs)}, {pct(last.correct / w.puzzles.length)} de acerto.</p>
        <p class="small">Folga. O ciclo {plan.cycle} ({CYCLES[plan.cycle - 1].name}, {plan.targetDays} {plan.targetDays === 1 ? 'dia' : 'dias'}) começa {wait <= 1 ? 'amanhã' : `em ${wait} dias (${fmtDay(plan.restUntil)})`}.</p>
      </>
    );
  }
  return (
    <>
      <p>Ciclo {plan.cycle} de {MAX_CYCLES} · {CYCLES[plan.cycle - 1].name}</p>
      <p class="small">
        Hoje: <strong>{plan.doneToday}/{plan.dailyGoal}</strong>{plan.doneToday >= plan.dailyGoal ? ' (meta cumprida)' : ''} ·{' '}
        {plan.startDay === null ? `prazo de ${plan.targetDays} ${plan.targetDays === 1 ? 'dia' : 'dias'}` : plan.late ? <span class="bad">prazo de {plan.targetDays} {plan.targetDays === 1 ? 'dia' : 'dias'} passou: termine o ciclo no ritmo de sempre</span> : `dia ${plan.dayOfCycle} de ${plan.targetDays}`}
      </p>
      <p class="small">
        Ciclo: {plan.done}/{w.puzzles.length} · {fmtMs(plan.elapsedMs)}{plan.targetMs !== null ? ` (meta: até ${fmtMs(plan.targetMs)}, metade do ciclo anterior)` : ''}
        {plan.done ? ` · ${pct(plan.accuracy)} de acerto` : ''}
      </p>
      {warn && (
        <p class="small notice-text">
          {warn === 'hard'
            ? `Pelo ritmo de agora, o ciclo 1 vai fechar abaixo de ${pct(CYCLE1_ACCURACY.lo)} de acerto: o conjunto está difícil para você. Siga até o fim calculando com calma; os erros viram material dos próximos ciclos, e o próximo bloco será montado com o seu rating atualizado.`
            : `Pelo ritmo de agora, o ciclo 1 vai fechar acima de ${pct(CYCLE1_ACCURACY.hi)} de acerto: o conjunto está fácil para você. Siga calculando a linha inteira; a velocidade vem nos próximos ciclos, e o próximo bloco será montado com o seu rating atualizado.`}
        </p>
      )}
    </>
  );
}

/** Cronograma: prazo, puzzles e minutos por dia (estimados) e foco de cada ciclo. */
export function CycleSchedule({ size, sec, current }: { size: number; sec: number; current?: number }) {
  const minutes = cycleMinutes(size, sec);
  return (
    <div class="table-scroll">
      <table>
        <thead><tr><th>Ciclo</th><th>Prazo</th><th>Por dia</th><th>Min/dia</th><th>Foco</th></tr></thead>
        <tbody>
          {CYCLE_DAYS.map((d, i) => (
            <tr class={current === i + 1 ? 'active' : ''}>
              <td>{i + 1}</td><td>{d} {d === 1 ? 'dia' : 'dias'}</td><td>{Math.ceil(size / d)}</td>
              <td>≈ {Math.round(minutes[i])}</td><td>{CYCLES[i].name}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Registro por ciclo, como a planilha de controle do método. */
export function CycleRecord({ w }: { w: Woodpecker }) {
  const n = w.puzzles.length;
  const entries = [...w.current];
  const results = entries.map(([, r]) => r);
  const missedNow = entries.filter(([, r]) => !r.success).map(([id]) => id);
  const open = results.length ? {
    startDay: results.reduce((m, r) => Math.min(m, r.day), Infinity),
    rawMs: results.reduce((t, r) => t + r.timeMs, 0),
    correct: results.filter((r) => r.success).length,
    count: results.length,
  } : null;
  // penalidade numa segunda linha: a coluna não alarga a tabela no celular
  const time = (raw: number, errors: number) => (
    <>{fmtMs(raw)}{errors ? <><br /><span class="muted small">+{fmtMs(errors * PENALTY_MS)}</span></> : ''}</>
  );
  const flagged = w.cycles[0] && cycle1OutOfRange(w.cycles[0].correct, n);
  return (
    <div class="table-scroll">
      <table class="record">
        <thead>
          <tr><th>Ciclo</th><th>Início</th><th>Término</th><th>Dias</th><th>Tempo</th><th>Média</th><th>Acertos</th><th>Erros</th><th>Esquecidos</th></tr>
        </thead>
        <tbody>
          {w.cycles.map((c, i) => {
            const days = c.endDay - c.startDay + 1;
            const out = i === 0 && cycle1OutOfRange(c.correct, n);
            const f = forgotten(w.cycles[i - 1], c.missed);
            return (
              <tr>
                <td>{i + 1}</td><td>{fmtDay(c.startDay)}</td><td>{fmtDay(c.endDay)}</td>
                <td class={days > CYCLE_DAYS[i] ? 'bad' : 'good'}>{days}/{CYCLE_DAYS[i]}</td>
                <td>{time(c.rawMs, n - c.correct)}</td><td>{Math.round(c.rawMs / n / 1000)} s</td>
                <td class={out ? 'bad' : ''}>{c.correct} ({pct(c.correct / n)}){out ? ' *' : ''}</td><td>{n - c.correct}</td>
                <td>{f === null ? '—' : f}</td>
              </tr>
            );
          })}
          {open && (
            <tr class="active">
              <td>{w.cycles.length + 1}</td><td>{fmtDay(open.startDay)}</td><td>…</td>
              <td>{Math.max(1, todayNum() - open.startDay + 1)}/{CYCLE_DAYS[w.cycles.length]}</td>
              <td>{time(open.rawMs, open.count - open.correct)}</td><td>{Math.round(open.rawMs / open.count / 1000)} s</td>
              <td>{open.correct}/{open.count}</td><td>{open.count - open.correct}</td>
              <td>{w.cycles.length ? forgotten(w.cycles.at(-1), missedNow) : '—'}</td>
            </tr>
          )}
        </tbody>
      </table>
      <p class="small muted">
        Tempo: de relógio; em cinza, os {PENALTY_MS / 1000} s por erro, que contam para a meta de metade do ciclo anterior.
        Dias: usados/prazo. Esquecidos: acertados no ciclo anterior e errados neste.
        {flagged ? ` * Ciclo 1 fora da faixa ideal de ${pct(CYCLE1_ACCURACY.lo)} a ${pct(CYCLE1_ACCURACY.hi)}.` : ''}
      </p>
    </div>
  );
}

/**
 * Montagem guiada (§3.8): o usuário escolhe as horas por semana; o app sugere o tamanho pelo
 * tempo por puzzle medido no Aprofundamento e pelo que há de inéditos na faixa certa.
 */
export function WoodpeckerSetup({ block, introKey, onStart, onExit }: { block: number; introKey: string; onStart: () => void; onExit: () => void }) {
  const s = useStore().state;
  const themes = THEMES.filter((t) => t.block === block);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [hours, setHours] = useState(3);
  const [size, setSize] = useState<number | null>(null); // null = o sugerido
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    Promise.all(themes.map((t) => store.ensurePack(t.key)))
      .then(() => setReady(true))
      .catch(() => setError('Sem conexão e os pacotes deste bloco ainda não estão no aparelho.'));
  }, [block]);

  const history = themes.flatMap((t) => s.history[t.key] ?? []);
  const sec = estimateSecPerPuzzle(history);
  const measured = history.filter((a) => a.level === 'I' || a.level === 'D').length >= 10;
  const available = ready ? woodpeckerAvailable(s, block, store.packs) : 0;
  const few = ready && available < WP_SKIP_BELOW;
  const ceiling = (s.settings.ceilingMin as number | undefined) ?? 60;
  const suggested = suggestSize(hours, sec, available);
  const n = size === null ? suggested : clampSize(size, available);
  const perDay = Math.ceil(n / CYCLE_DAYS[0]);
  const minutes = cycleMinutes(n, sec);
  const minPerDay = Math.round(minutes[0]);
  const heaviest = Math.max(...minutes.slice(0, -1));

  const start = async () => {
    setBusy(true);
    const built = buildWoodpecker(s, block, store.packs, Math.random, n);
    if ('needPack' in built) {
      setBusy(false);
      return setError('Pacote do bloco ausente. Tente de novo com conexão.');
    }
    await store.emit(
      { type: 'woodpeckerCreated', payload: { setId: uuid(), block, puzzles: built, hoursPerWeek: hours, secPerPuzzle: sec } },
      built,
    );
    await store.emit({ type: 'introSeen', payload: { key: introKey, exampleIds: [] } });
    onStart();
  };

  // rating baixo: quase nenhum puzzle inédito na faixa; o currículo segue sem o Woodpecker deste bloco
  const skip = async () => {
    setBusy(true);
    await store.emit({ type: 'woodpeckerSkipped', payload: { block, available } });
    await store.emit({ type: 'introSeen', payload: { key: introKey, exampleIds: [] } });
    onStart();
  };

  return (
    <div class="stack">
      <div class="card intro">
        <div class="muted small">Bloco {block} · {themes.map((t) => t.label).join(', ')}</div>
        <h2>{WOODPECKER_INTRO.title}</h2>
        {WOODPECKER_INTRO.body.map((p) => <p>{p}</p>)}
      </div>
      <div class="card">
        <h3>Monte o seu conjunto</h3>
        {error ? <p class="bad">{error}</p> : !ready ? <p class="muted">Carregando os puzzles do bloco…</p> : (
          <>
            <label class="row">Quanto tempo você tem por semana?
              <select value={String(hours)} onChange={(e) => { setHours(+(e.target as HTMLSelectElement).value); setSize(null); }}>
                {HOURS_OPTIONS.map((h) => <option value={h}>{h} h</option>)}
              </select>
            </label>
            <p class="small muted">
              Estimativa: {sec} s por puzzle no ciclo 1 {measured ? '(mediana do seu Aprofundamento nestes temas, um pouco mais difíceis: a estimativa é folgada)' : `(padrão de ${DEFAULT_SEC} s, ainda sem histórico suficiente)`}.
              Há {available} puzzles inéditos destes temas na dificuldade certa para o seu rating ({Math.round(s.R)}): acerto esperado de uns 65% a 90%, começando pelos de {pct(CYCLE1_ACCURACY.lo)} a {pct(CYCLE1_ACCURACY.hi)}.
            </p>
            {few && (
              <p class="small notice-text">
                {available === 0 ? 'Não há' : `Há só ${available}`} puzzles inéditos destes temas fáceis o bastante para o seu rating: poucos para o método funcionar.
                Você pode pular o Woodpecker deste bloco e seguir para o próximo tema; os temas continuam nas revisões e na Simulação.
                Se o seu rating de puzzles estiver desatualizado, corrija em Config.
              </p>
            )}
            {!few && available < 250 && <p class="small notice-text">Há poucos puzzles nessa faixa para o seu rating, então o conjunto fica menor que o habitual. É melhor um conjunto menor na dificuldade certa do que um maior e difícil demais.</p>}
            <div class="row">
              <span>Tamanho do conjunto:</span>
              <button aria-label="Menos" disabled={n <= Math.min(SIZE.min, available)} onClick={() => setSize(n - SIZE.step)}>−</button>
              <strong>{n}</strong>
              <button aria-label="Mais" disabled={n >= Math.min(SIZE.max, available)} onClick={() => setSize(n + SIZE.step)}>+</button>
              {size !== null && n !== suggested && <button class="ghost" onClick={() => setSize(null)}>Sugerido: {suggested}</button>}
            </div>
            <p class="small">
              Ciclo 1: {perDay} puzzles por dia durante {CYCLE_DAYS[0]} dias, cerca de {minPerDay} min por dia. Enquanto cada ciclo levar metade do tempo do anterior, o tempo por dia fica parecido; nos ciclos finais ele sobe, porque nenhum puzzle se resolve em menos de uns {FLOOR_SEC} s. O ciclo 7 (tudo num dia) é o dia de esforço.
            </p>
            {heaviest > ceiling && <p class="small notice-text">Algum ciclo antes do 7º pede mais que o seu teto de sessão ({ceiling} min). Nesses dias, faça mais de uma sessão, ou escolha um conjunto menor.</p>}
            <p class="small muted">Referência do método: de 250 a 300 puzzles para quem trabalha, de 500 a 1000 para quem tem mais tempo. A sugestão vem das horas que você escolheu: cabe nelas no ciclo 1 e em até 1,5 vez a média diária delas nos ciclos curtos.</p>
            <CycleSchedule size={n} sec={sec} />
          </>
        )}
      </div>
      <div class="row sticky-actions">
        {few
          ? <button class="primary big" disabled={busy} onClick={skip}>Pular o Woodpecker deste bloco</button>
          : <button class="primary big" disabled={!ready || busy || !!error || n === 0} onClick={start}>Montar e começar o ciclo 1</button>}
        {few && available > 0 && <button disabled={busy} onClick={start}>Montar mesmo assim ({n})</button>}
        <button onClick={onExit}>Depois</button>
      </div>
    </div>
  );
}

/** Aba Woodpecker: conjunto em andamento, registro dos ciclos e conjuntos já concluídos. */
export function WoodpeckerView({ onTrain }: { onTrain?: () => void }) {
  const s = useStore().state;
  const due = woodpeckerDue(s);
  const w = s.woodpecker;
  const day = todayNum();
  return (
    <div class="stack">
      {w ? (
        <div class="card">
          <div class="muted small">Bloco {w.block} · {w.puzzles.length} puzzles · {w.hoursPerWeek} h por semana</div>
          <h2>Woodpecker</h2>
          <CycleStatus w={w} />
          <NowBox s={s} label={false} />
          <h3>Registro</h3>
          {w.cycles.length || w.current.size ? <CycleRecord w={w} /> : <p class="small muted">O registro começa no primeiro puzzle do ciclo 1.</p>}
          <h3>Cronograma</h3>
          <CycleSchedule size={w.puzzles.length} sec={w.secPerPuzzle} current={cyclePlan(w, day).cycle} />
        </div>
      ) : (
        <div class="card">
          <h2>Woodpecker</h2>
          {due !== null && !s.progress && onTrain && (
            <p><button class="primary" onClick={onTrain}>Montar o conjunto do Bloco {due}</button></p>
          )}
          <p>Ao fim de cada bloco de temas (1 a 4), você monta um conjunto fixo com os temas do bloco e o resolve em até 7 ciclos, com prazo cada vez menor (28, 14, 7, 4, 3, 2 e 1 dia) e, em cada volta, metade do tempo da anterior.</p>
          <p class="small muted">Por quê: estudar o tema ensina o padrão; repetir o mesmo conjunto em ciclos cada vez mais curtos faz o padrão saltar aos olhos sem cálculo longo.</p>
          <CycleSchedule size={300} sec={DEFAULT_SEC} />
          <p class="small muted">Exemplo com 300 puzzles a {DEFAULT_SEC} s cada no ciclo 1.</p>
        </div>
      )}
      {[...s.woodpeckerDone].reverse().map((d) => (
        <div class="card">
          <h3>Bloco {d.block} · concluído em {d.cycles.length} {d.cycles.length === 1 ? 'ciclo' : 'ciclos'}</h3>
          <CycleRecord w={d} />
        </div>
      ))}
    </div>
  );
}
