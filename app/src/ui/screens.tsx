// Telas: Hoje, Progresso, Woodpecker, Configurações e card de tema (§3.9).
import { useEffect, useState } from 'preact/hooks';
import { currentMetric, proposedCut, requiredDays } from '../core/advance';
import { THEMES, themeByKey, themeName, type Theme } from '../core/curriculum';
import { dayQuotaMet, QUOTA, inSimulation, pendingIntro, woodpeckerDue, type State } from '../core/fold';
import { ThemeStudy } from './learn';
import { CycleStatus, NowBox } from './woodpecker';
import { dueCards, pauseDays } from '../core/selector';
import { cutFor, dayOf, tzOffsetNow } from '../core/rules';
import { exportBackup, type Backup } from '../data/db';
import { fetchPuzzleRating, type LichessPuzzleRating } from '../data/lichess';
import { getSyncConfig, setSyncConfig, TOKEN_URL } from '../data/sync';
import { isPersisted, persistenceAvailable, requestPersistence } from '../data/persist';
import { applyBoardTheme, applyPieceSet, BOARD_THEMES, boardThemeKey, PIECE_SETS, pieceSetKey, pieceUrl } from './boardTheme';
import { CgPiece } from './Board';
import { getPrefs, setPref } from './prefs';
import { playSound } from './sound';
import { RESET_NOTICE_KEY, store, useStore } from '../store';
import { cyclePlan } from '../core/woodpecker';
import type { AttemptPayload, SettingKey } from '../core/types';

const PHASE: Record<string, string> = { immersion: 'Imersão', deepening: 'Aprofundamento', consolidation: 'Consolidação' };
const pct = (x: number) => `${Math.round(x * 100)}%`;
const todayNum = () => dayOf(Date.now(), tzOffsetNow());
const validRating = (v: string) => v.trim() !== '' && +v >= 400 && +v <= 3500;
const clampRating = (v: number) => Math.round(Math.min(3500, Math.max(400, v)));

function quotaText(s: State): string {
  const p = s.progress!;
  if (s.lastDayCounted === todayNum() || dayQuotaMet(p)) return 'cota de hoje cumprida';
  if (p.phase === 'immersion') return `${p.count.quota}/${QUOTA.immersion} primeiras tentativas`;
  if (p.phase === 'deepening') return `${p.count.quota}/${QUOTA.deepening} primeiras tentativas`;
  return `reteste ${p.count.retest}/${QUOTA.retest} · tema fraco ${p.count.weak}/${QUOTA.weak}`;
}

/** Dia de folga entre ciclos do Woodpecker (sem tema em andamento). */
const restDay = (s: State) => !s.progress && !!s.woodpecker && cyclePlan(s.woodpecker, todayNum()).restUntil !== null;

function startLabel(s: State, due: number): string {
  const intro = pendingIntro(s);
  if (restDay(s)) return due ? 'Fazer as revisões' : 'Folga hoje';
  if (!intro) return 'Começar sessão';
  if (intro.startsWith('woodpecker-')) return 'Montar o conjunto Woodpecker';
  return intro === 'simulation' ? 'Conhecer a Simulação' : 'Conhecer o novo tema';
}

export function Today({ onTrain, onTheme }: { onTrain: () => void; onTheme: (k: string) => void }) {
  const st = useStore();
  const s = st.state;
  const [rating, setRating] = useState('');
  // como o seletor: só fichas cujo puzzle está copiado no aparelho
  const due = dueCards(s, todayNum()).filter((c) => st.lookup.has(c.puzzleId)).length;
  const cut = proposedCut(s);
  const lastBackup = s.settings.lastBackup as number | undefined;
  const sync = getSyncConfig();
  const synced = !!sync?.lastSync && Date.now() - sync.lastSync < 7 * 86_400_000;
  // sem backup nenhum, conta a partir do primeiro uso (não avisa quem começou ontem)
  const firstUse = st.events.reduce((m, e) => Math.min(m, e.ts), Date.now());
  const backupOld = !synced && st.events.length > 50 && Date.now() - (lastBackup ?? firstUse) > 7 * 86_400_000;

  if (!s.ratingKnown)
    return (
      <div class="stack">
        <ResetNotice />
        <div class="card">
          <h2>Bem-vindo ao AIChess</h2>
          <p>Para calibrar a dificuldade, informe seu rating de <strong>puzzles</strong> do Lichess (não o de partidas) ou faça o nivelamento com 20 puzzles.</p>
          <div class="row">
            <input type="number" inputMode="numeric" min={400} max={3500} placeholder="Ex.: 1500" value={rating}
              onInput={(e) => setRating((e.target as HTMLInputElement).value)} />
            <button class="primary" disabled={!validRating(rating)}
              onClick={async () => { await store.emit({ type: 'settingSet', payload: { key: 'rating', value: clampRating(+rating) } }); await store.runAuto(); }}>
              Salvar
            </button>
          </div>
          {rating !== '' && !validRating(rating) && <p class="small bad">Use um número entre 400 e 3500.</p>}
          <p class="muted small">ou busque pelo seu usuário do Lichess</p>
          <LichessImport />
          <p class="muted small">ou</p>
          <button onClick={onTrain}>Fazer o nivelamento ({s.placement.length}/20)</button>
        </div>
      </div>
    );

  const p = s.progress;
  const wp = s.woodpecker;
  return (
    <div class="stack">
      <ResetNotice />
      {cut && <CutCard />}
      {backupOld && <div class="card notice small">{lastBackup ? 'Seu último backup tem mais de 7 dias.' : 'Você ainda não fez backup.'} Ative a sincronização ou exporte em Config., principalmente se usa outro aparelho.</div>}
      {sync?.lastError && <div class="card notice small bad">Sincronização: {sync.lastError}</div>}

      <div class="card hero">
        {p ? (
          <>
            <div class="muted small">Bloco {themeByKey(p.start.theme)!.block} · tema {p.index + 1}/{THEMES.length}{p.start.cycle === 2 ? ' · repetição do tema' : ''}</div>
            <h2 class="link" onClick={() => onTheme(p.start.theme)}>{themeName(p.start.theme)}</h2>
            {/* cota de hoje já contada: hoje foi o dia `daysDone`, não o seguinte */}
            <p>{PHASE[p.phase]} · dia {Math.min(s.lastDayCounted === todayNum() ? Math.max(1, p.daysDone) : p.daysDone + 1, requiredDays(p))} de {requiredDays(p)}{p.extensions ? ` (+${p.extensions} extensão)` : ''}</p>
            <p class="small">{quotaText(s)}</p>
          </>
        ) : wp ? (
          <>
            <div class="muted small">Bloco {wp.block} · {wp.puzzles.length} puzzles</div>
            <h2>Woodpecker</h2>
            <CycleStatus w={wp} />
          </>
        ) : woodpeckerDue(s) !== null ? (
          <>
            <div class="muted small">Bloco {woodpeckerDue(s)} concluído</div>
            <h2>Woodpecker</h2>
            <p>Hora de montar o conjunto fixo do bloco e começar os 7 ciclos.</p>
          </>
        ) : inSimulation(s) ? (
          <>
            <h2>Fase de Simulação</h2>
          </>
        ) : (
          <p>Preparando o próximo tema…</p>
        )}
        <NowBox s={s} label={false} />
        <p class="small muted">Revisões pendentes: {due} · seu rating: {Math.round(s.R)}</p>
        {s.progress && pauseDays(s, todayNum()) > 2 && <p class="small">Você ficou mais de 2 dias fora: a sessão começa com 15 min de revisão do tema.</p>}
        <button class="primary big" data-start disabled={restDay(s) && !due} onClick={onTrain}>{startLabel(s, due)}</button>
      </div>
      <WeekCard />
    </div>
  );
}

/** Aviso único, depois do recomeço da versão 2, para quem já usava o app. */
function ResetNotice() {
  const [show, setShow] = useState(() => localStorage.getItem(RESET_NOTICE_KEY) === '1');
  if (!show) return null;
  return (
    <div class="card notice">
      <h3>O método mudou e o progresso recomeçou</h3>
      <p class="small">
        O app agora segue o método Woodpecker por inteiro: ao fim de cada bloco de temas, um conjunto fixo resolvido em até 7 ciclos,
        com prazos de 28 dias a 1 dia. Como as etapas e o registro mudaram, o progresso anterior foi zerado e o
        guia do método mostra o plano novo. Configurações como o teto da sessão também voltaram ao padrão: confira em Config.
      </p>
      <button onClick={() => { localStorage.removeItem(RESET_NOTICE_KEY); setShow(false); }}>Entendi</button>
    </div>
  );
}

/** Busca o rating de puzzles pelo nome de usuário (API pública do Lichess, sem login). */
function LichessImport() {
  const [name, setName] = useState(() => localStorage.getItem('aichess.lichessUser') ?? '');
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<LichessPuzzleRating | null>(null);
  const [error, setError] = useState('');
  const search = async () => {
    setBusy(true);
    setError('');
    setFound(null);
    try {
      const r = await fetchPuzzleRating(name);
      localStorage.setItem('aichess.lichessUser', r.username);
      setFound(r);
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };
  const use = async () => {
    await store.emit({ type: 'settingSet', payload: { key: 'rating', value: Math.round(found!.rating) } });
    await store.runAuto();
    setFound(null);
  };
  return (
    <div>
      <form class="row" onSubmit={(e) => { e.preventDefault(); search(); }}>
        <input placeholder="Usuário do Lichess" autocomplete="username" autocapitalize="off" spellcheck={false}
          value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
        <button disabled={busy || !name.trim()}>{busy ? 'Buscando…' : 'Buscar rating'}</button>
      </form>
      {error && <p class="small bad">{error}</p>}
      {found && (
        <div class="row">
          <span>
            <strong>{found.username}</strong>: puzzles {Math.round(found.rating)}{found.provisional ? '?' : ''}{' '}
            <span class="muted small">({found.games} puzzles, RD {Math.round(found.rd)}{found.provisional ? ', provisório' : ''})</span>
          </span>
          <button class="primary" onClick={use}>Usar este rating</button>
        </div>
      )}
    </div>
  );
}

/** Últimos 7 dias contra os 7 anteriores: dias de estudo, puzzles, acerto e rapidez. */
function weekStats(fromDay: number, toDay: number) {
  const s = store.state;
  const cutMs = s.progress?.start.cutMs ?? (s.settings.cutMs as number | undefined) ?? 20_000;
  const evs = store.events.filter(
    (e) => {
      if (e.type !== 'attempt') return false;
      const a = e.payload as AttemptPayload;
      const d = dayOf(e.ts, a.tzOffset);
      return a.slot !== 'placement' && d >= fromDay && d <= toDay;
    },
  );
  const atts = evs.map((e) => e.payload as AttemptPayload);
  const right = atts.filter((a) => a.success && !a.hint);
  return {
    n: atts.length,
    days: new Set(evs.map((e) => dayOf(e.ts, (e.payload as AttemptPayload).tzOffset))).size,
    acc: atts.length ? right.length / atts.length : 0,
    fast: right.length ? right.filter((a) => a.timeMs < cutFor(a.len, cutMs)).length / right.length : 0,
  };
}

function WeekCard() {
  useStore();
  // dias de calendário: hoje e os 6 anteriores, contra os 7 antes deles
  const t = todayNum();
  const cur = weekStats(t - 6, t);
  const prev = weekStats(t - 13, t - 7);
  if (!cur.n && !prev.n) return null;
  const trend = (a: number, b: number, n: number) =>
    !n || Math.abs(a - b) < 0.02 ? '' : a > b ? ' ▲' : ' ▼';
  return (
    <div class="card week">
      <h3>Últimos 7 dias</h3>
      <div class="week-grid">
        <div><strong>{cur.days}</strong><span>{cur.days === 1 ? 'dia' : 'dias'} de estudo</span></div>
        <div><strong>{cur.n}</strong><span>puzzles{prev.n ? ` (antes: ${prev.n})` : ''}</span></div>
        <div><strong>{pct(cur.acc)}{trend(cur.acc, prev.acc, prev.n)}</strong><span>acerto</span></div>
        <div><strong>{pct(cur.fast)}{trend(cur.fast, prev.fast, prev.n)}</strong><span>acertos rápidos</span></div>
      </div>
      {prev.n > 0 && <p class="small muted">▲ ▼ comparam com os 7 dias anteriores.</p>}
    </div>
  );
}

/** Conforto de uso: sons, avanço automático e como desenhar setas. Preferências só deste aparelho. */
function ComfortCard() {
  const [prefs, setPrefs] = useState(getPrefs);
  const toggle = (k: 'sound' | 'autoNext') => {
    setPref(k, !prefs[k]);
    setPrefs(getPrefs());
    if (k === 'sound' && !prefs.sound) playSound('move');
  };
  const android = /Android/i.test(navigator.userAgent);
  return (
    <div class="card">
      <h3>Conforto</h3>
      <label class="row"><input type="checkbox" checked={prefs.sound} onChange={() => toggle('sound')} /> Sons (lance, captura, xeque, acerto e erro)</label>
      {prefs.sound && (
        <label class="row">Estilo dos sons
          <select value={prefs.soundStyle} onChange={(e) => {
            setPref('soundStyle', (e.target as HTMLSelectElement).value as 'wood' | 'simple');
            setPrefs(getPrefs());
            playSound('move');
            setTimeout(() => playSound('capture'), 350);
          }}>
            <option value="wood">Madeira (estilo dos sites de xadrez)</option>
            <option value="simple">Simples</option>
          </select>
        </label>
      )}
      <label class="row"><input type="checkbox" checked={prefs.autoNext} onChange={() => toggle('autoNext')} /> Ir sozinho para o próximo puzzle depois de acertar</label>
      <h4>Setas e círculos no tabuleiro</h4>
      {android ? (
        <p class="small">Segure um dedo numa área vazia fora do tabuleiro e arraste outro dedo no tabuleiro: sai uma seta. Tocar e soltar numa casa marca um círculo. Repetir a mesma seta apaga; tocar no tabuleiro apaga todas.</p>
      ) : (
        <p class="small">Clique com o botão direito e arraste: seta. Clique direito numa casa: círculo. Com <kbd>Shift</kbd> fica vermelha, com <kbd>Alt</kbd> azul, com os dois amarela. Clique esquerdo apaga. No celular: um dedo parado fora do tabuleiro e outro arrastando nele.</p>
      )}
      <p class="small muted">Funciona no treino, no rascunho do cálculo, na solução e nos exemplos dos temas. As setas somem quando a posição muda.</p>
    </div>
  );
}

/** Firefox: instalação pelo menu (não há prompt automático) e armazenamento persistente. */
function DeviceCard() {
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [denied, setDenied] = useState(false);
  useEffect(() => {
    isPersisted().then(setPersisted);
  }, []);
  const android = /Android/i.test(navigator.userAgent);
  return (
    <div class="card">
      <h3>Instalar e proteger os dados</h3>
      {android ? (
        <p class="small">No Firefox do celular: menu <strong>⋮</strong> → <strong>Adicionar à tela inicial</strong> (ou <strong>Instalar</strong>). O AIChess abre em tela cheia e funciona offline.</p>
      ) : (
        <p class="small">No PC, fixe a aba (botão direito na aba → <strong>Fixar aba</strong>) ou adicione aos favoritos. Depois do primeiro uso, o app funciona offline.</p>
      )}
      <p class="small">
        Armazenamento persistente: {persisted === null ? '…' : persisted ? <span class="good">ativo</span> : <span class="bad">não ativo</span>}.{' '}
        {!persisted && 'Sem ele, o navegador pode apagar o progresso se faltar espaço.'}
      </p>
      {persisted === false &&
        (persistenceAvailable() ? (
          <button onClick={async () => { const ok = await requestPersistence(); setPersisted(ok); if (!ok) setDenied(true); }}>Proteger meus dados</button>
        ) : (
          <p class="small muted">Disponível só no endereço com HTTPS (o app publicado), não pelo IP da rede local.</p>
        ))}
      {denied && !persisted && (
        <p class="small muted">O Firefox não concedeu agora. No PC ele mostra um aviso no canto da barra de endereço; no Android, concede sozinho quando o app está instalado na tela inicial.</p>
      )}
    </div>
  );
}

function SyncCard() {
  const st = useStore();
  const [token, setToken] = useState('');
  const [msg, setMsg] = useState('');
  const cfg = getSyncConfig();
  const run = async () => {
    setMsg('');
    try {
      await st.sync();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const connect = async () => {
    setSyncConfig({ token: token.trim() });
    setToken('');
    await run();
    if (getSyncConfig()?.lastError && !getSyncConfig()?.lastSync) setSyncConfig(null);
  };
  if (!cfg?.token)
    return (
      <div class="card">
        <h3>Sincronizar entre aparelhos</h3>
        <p class="small">O progresso fica guardado num <strong>Gist secreto</strong> da sua conta do GitHub. Cada aparelho une o que tem com o que está lá, então dá para treinar no celular e no PC, até offline, e sincronizar depois.</p>
        <ol class="small">
          <li><a href={TOKEN_URL} target="_blank" rel="noopener">Crie um token no GitHub</a> só com a permissão <code>gist</code> (o link já vem preenchido). Escolha a validade que preferir.</li>
          <li>Cole o token abaixo e conecte. Nos outros aparelhos, faça o mesmo com o mesmo token: o app encontra o Gist sozinho.</li>
        </ol>
        <form class="row" onSubmit={(e) => { e.preventDefault(); connect(); }}>
          <input type="password" autocomplete="off" placeholder="Token do GitHub" value={token} onInput={(e) => setToken((e.target as HTMLInputElement).value)} />
          <button class="primary" disabled={!token.trim() || st.syncing}>Conectar</button>
        </form>
        <p class="small muted">O token fica salvo só neste aparelho e não vai para o Gist nem para o backup. O app sincroniza ao abrir e ao terminar cada sessão.</p>
        {(msg || st.syncMsg) && <p class="small">{msg || st.syncMsg}</p>}
      </div>
    );
  return (
    <div class="card">
      <h3>Sincronizar entre aparelhos</h3>
      <p class="small">
        Conectado.{' '}
        {cfg.lastSync ? `Última sincronização: ${new Date(cfg.lastSync).toLocaleString('pt-BR')}.` : 'Ainda não sincronizou.'}
        {cfg.gistId && <> <a href={`https://gist.github.com/${cfg.gistId}`} target="_blank" rel="noopener">Ver o Gist</a>.</>}
      </p>
      <div class="row">
        <button class="primary" disabled={st.syncing} onClick={run}>{st.syncing ? 'Sincronizando…' : 'Sincronizar agora'}</button>
        <button onClick={() => { setSyncConfig(null); setMsg('Desconectado. O Gist continua na sua conta.'); }}>Desconectar</button>
      </div>
      {(msg || st.syncMsg) && <p class="small">{msg || st.syncMsg}</p>}
    </div>
  );
}

function BoardPicker() {
  const [current, setCurrent] = useState(boardThemeKey());
  const [pieces, setPieces] = useState(pieceSetKey());
  return (
    <div class="card">
      <h3>Tabuleiro</h3>
      <div class="swatches">
        {BOARD_THEMES.map((t) => (
          <button class={`swatch ${current === t.key ? 'on' : ''}`} title={t.label} aria-label={t.label} aria-pressed={current === t.key}
            onClick={() => { applyBoardTheme(t.key); setCurrent(t.key); }}>
            <span style={{ background: `linear-gradient(135deg, ${t.light} 0 50%, ${t.dark} 50% 100%)` }} />
            <small>{t.label}</small>
          </button>
        ))}
      </div>
      <h4>Peças</h4>
      <div class="swatches">
        {PIECE_SETS.map((p) => (
          <button class={`swatch ${pieces === p.key ? 'on' : ''}`} title={p.label} aria-label={p.label} aria-pressed={pieces === p.key}
            onClick={() => { applyPieceSet(p.key); setPieces(p.key); }}>
            {p.key === 'cburnett' ? (
              <span class="cg-wrap piece-thumb"><CgPiece class="knight white" /></span>
            ) : (
              <span class="piece-thumb" style={{ backgroundImage: `url("${pieceUrl(p.key, 'w', 'N')}")` }} />
            )}
            <small>{p.label}</small>
          </button>
        ))}
      </div>
      <p class="small muted">Vale para este aparelho.</p>
    </div>
  );
}

/** Proposta de calibração do corte de tempo (§3.2). O próximo tema espera a resposta. */
export function CutCard({ onAnswered }: { onAnswered?: () => void }) {
  const s = useStore().state;
  const cut = proposedCut(s);
  if (!cut) return null;
  const current = ((s.settings.cutMs as number | undefined) ?? 20_000) / 1000;
  const answer = async (value: number) => {
    await store.emit({ type: 'settingSet', payload: { key: 'cutMs', value } });
    if (cut.stage === 2) await store.emit({ type: 'settingSet', payload: { key: 'cutReview', value: true } });
    await store.runAuto();
    onAnswered?.();
  };
  return (
    <div class="card notice">
      <h3>Corte de tempo</h3>
      <p>{cut.reason} Ajustar o corte de {current}s para {cut.value / 1000}s (×1,5 em puzzles de 2 lances)?</p>
      <p class="small muted">O próximo tema começa depois da sua resposta e usa o corte escolhido.</p>
      <div class="row">
        <button class="primary" onClick={() => answer(cut.value)}>Ajustar para {cut.value / 1000}s</button>
        <button onClick={() => answer(current * 1000)}>Manter {current}s</button>
      </div>
    </div>
  );
}

export function ThemeCard({ theme, onBack }: { theme: string; onBack: () => void }) {
  const s = useStore().state;
  return (
    <div class="stack">
      <button class="ghost" onClick={onBack}>← Voltar</button>
      <ThemeStudy theme={theme} />
      <div class="card">
        <h3>Sua cobertura por peça e setor</h3>
        <Coverage s={s} theme={theme} />
      </div>
    </div>
  );
}

function Coverage({ s, theme }: { s: State; theme: string }) {
  const h = s.history[theme] ?? [];
  if (!h.length) return <p class="muted small">Sem tentativas ainda.</p>;
  const pieces = ['P', 'N', 'B', 'R', 'Q', 'K'];
  const sectors = [['q', 'a–c'], ['c', 'd–e'], ['k', 'f–h']];
  const n = (pc: string, sec: string) => h.filter((a) => a.v[0] === pc && a.v[1] === sec).length;
  return (
    <table class="cover">
      <thead><tr><th />{sectors.map(([, l]) => <th>{l}</th>)}</tr></thead>
      <tbody>
        {pieces.map((pc) => (
          <tr><th>{pc}</th>{sectors.map(([k]) => <td class={n(pc, k) ? '' : 'muted'}>{n(pc, k)}</td>)}</tr>
        ))}
      </tbody>
    </table>
  );
}

function Spark({ points }: { points: number[] }) {
  if (points.length < 2) return null;
  const lo = Math.min(...points), hi = Math.max(...points), span = hi - lo || 1;
  const d = points.map((y, i) => `${44 + (i / (points.length - 1)) * 254},${60 - ((y - lo) / span) * 52 - 4}`).join(' ');
  return (
    <svg viewBox="0 0 300 60" class="spark" role="img" aria-label="Evolução de R">
      <polyline points={d} fill="none" stroke="currentColor" stroke-width="2" />
      <text x="0" y="11" class="small">{Math.round(hi)}</text>
      <text x="0" y="58" class="small">{Math.round(lo)}</text>
    </svg>
  );
}

const ERR_LABEL: Record<string, string> = {
  visualization: 'Visualização', unknownPattern: 'Padrão desconhecido', defenseIgnored: 'Defesa ignorada', rush: 'Pressa',
};

export function Progress({ onTheme }: { onTheme: (k: string) => void }) {
  const s = useStore().state;
  const row = (t: Theme, i: number) => {
    const done = s.done[t.key];
    const active = s.progress?.start.theme === t.key;
    const h = s.history[t.key] ?? [];
    const m = active ? currentMetric(s.progress!) : null;
    return (
      <tr class={active ? 'active' : ''} onClick={() => onTheme(t.key)}>
        <td>{i + 1}</td>
        <td>{t.label}</td>
        <td>{done ? (done.pending ? <span class="bad">pendente{done.deferred ? ' (reteste adiado)' : ''}</span> : <span class="good">ok</span>) : active ? PHASE[s.progress!.phase] : ''}</td>
        <td>{s.rt[t.key] ? Math.round(s.rt[t.key]) : ''}</td>
        <td>{m && m.n ? `${pct(m.accuracy)} · ${pct(m.fastRate)}` : h.length ? pct(h.filter((a) => a.success).length / h.length) : ''}</td>
      </tr>
    );
  };
  const total = Object.values(s.categories).reduce((a, b) => a + b, 0);
  return (
    <div class="stack">
      <div class="card">
        <h2>{s.ratingKnown ? <>Seu rating: {Math.round(s.R)}</> : 'Rating ainda não calibrado'}</h2>
        <Spark points={s.ratingHistory.map((r) => r.R)} />
        <p class="small muted">{s.daysStudied.size} dias de estudo · {[...s.seen.keys()].length} puzzles vistos</p>
      </div>
      <div class="card">
        <h3>Temas</h3>
        <p class="small muted">Rating: o seu rating dentro do tema. Toque num tema para estudar a teoria.</p>
        <div class="table-scroll"><table class="themes">
          <thead><tr><th>#</th><th>Tema</th><th>Status</th><th>Rating</th><th>Acerto · rápidos</th></tr></thead>
          <tbody>{THEMES.map(row)}</tbody>
        </table></div>
        {s.progress && (() => {
          const m = currentMetric(s.progress);
          return m.n ? (
            <p class="small">Tema atual: acerto {m.correct}/{m.n} {m.accuracyOk ? '✓' : '✗'} · rápidos {m.fast}/{m.correct} {m.timeOk ? '✓' : '✗'} (meta {pct(s.progress.start.goal)}{s.progress.start.goal < 0.9 ? ', ajustada' : ''}; corte {s.progress.start.cutMs / 1000}s)</p>
          ) : null;
        })()}
      </div>
      <div class="card">
        <h3>Erros por categoria</h3>
        {total ? Object.entries(s.categories).map(([k, n]) => (
          <div class="bar"><span>{ERR_LABEL[k]}</span><div><i style={{ width: pct(n / total) }} /></div><span>{n}</span></div>
        )) : <p class="muted small">Nenhum erro diagnosticado ainda.</p>}
      </div>
    </div>
  );
}

export function Settings({ onGuide }: { onGuide: () => void }) {
  const st = useStore();
  const s = st.state;
  const [msg, setMsg] = useState('');
  const [ratingMsg, setRatingMsg] = useState('');
  const set = (key: SettingKey, value: number | boolean) =>
    store.emit({ type: 'settingSet', payload: { key, value } });

  const doExport = async () => {
    const b = await exportBackup();
    const name = `aichess-backup-${new Date().toISOString().slice(0, 10)}.json`;
    const file = new File([JSON.stringify(b)], name, { type: 'application/json' });
    const download = () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(file);
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    };
    try {
      // Se o navegador compartilhar arquivos (ex.: para o Drive), usa a folha de compartilhamento
      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: 'Backup do AIChess' });
        } catch (e) {
          // o gesto do usuário pode expirar enquanto o backup é lido: cai no download
          if ((e as Error).name !== 'NotAllowedError') throw e;
          download();
        }
      } else download();
    } catch (e) {
      setMsg((e as Error).name === 'AbortError' ? 'Exportação cancelada.' : `Falha ao exportar: ${(e as Error).message}`);
      return;
    }
    await set('lastBackup', Date.now());
    setMsg(`Exportados ${b.events.length} eventos e ${b.puzzles.length} puzzles.`);
  };
  const doImport = async (file: File) => {
    try {
      let data: Backup;
      try {
        data = JSON.parse(await file.text()) as Backup;
      } catch {
        return setMsg('Este arquivo não é um backup do AIChess (ou está corrompido). Nada foi importado.');
      }
      const { added, legacy } = await store.importBackupDetailed(data);
      setMsg(
        added ? `Importação concluída: ${added} eventos novos.${legacy ? ` ${legacy} eram da versão anterior do método e não contam.` : ''}`
        : legacy ? 'Este backup é da versão anterior do método, cujo progresso recomeçou do zero: nada dele foi importado.'
        : 'Nada novo: este backup já estava todo neste aparelho.',
      );
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  return (
    <div class="stack">
      <div class="card">
        <h3>Rating (R)</h3>
        <p class="small muted">{s.ratingKnown ? `Atual: ${Math.round(s.R)}.` : 'Ainda não calibrado.'} Mudar o rating afeta só temas ainda não iniciados.</p>
        <form class="row" onSubmit={async (e) => {
          e.preventDefault();
          const input = e.currentTarget.elements.namedItem('r') as HTMLInputElement;
          if (!validRating(input.value)) return setRatingMsg('Use um número entre 400 e 3500.');
          const v = clampRating(+input.value);
          await set('rating', v);
          input.value = '';
          setRatingMsg(`Rating definido: ${v}.`);
        }}>
          <input name="r" type="number" inputMode="numeric" min={400} max={3500} placeholder={String(Math.round(s.R))} onInput={() => setRatingMsg('')} />
          <button>Definir</button>
        </form>
        {ratingMsg && <p class="small">{ratingMsg}</p>}
        <LichessImport />
      </div>
      <BoardPicker />
      <ComfortCard />
      <div class="card">
        <h3>Sessão</h3>
        <label class="row">Teto da sessão (min)
          <select value={String(s.settings.ceilingMin ?? 60)} onChange={(e) => set('ceilingMin', +(e.target as HTMLSelectElement).value)}>
            {[45, 60, 75, 90].map((m) => <option value={m}>{m}</option>)}
          </select>
        </label>
        <label class="row"><input type="checkbox" checked={s.settings.calcInImmersion === true} onChange={(e) => set('calcInImmersion', (e.target as HTMLInputElement).checked)} /> Modo "calcule antes de mover" também na Imersão</label>
        <label class="row"><input type="checkbox" checked={s.settings.showReminder !== false} onChange={(e) => set('showReminder', (e.target as HTMLInputElement).checked)} /> Mostrar lembrete Xeques · Capturas · Ameaças</label>
        <p class="small muted">Corte de tempo: {((s.settings.cutMs as number | undefined) ?? 20_000) / 1000}s (1 lance) · ×1,5 para 2 lances</p>
      </div>
      <SyncCard />
      <DeviceCard />
      <div class="card">
        <h3>Backup manual</h3>
        <p class="small muted">Exporte num aparelho e importe no outro. A importação une os dois históricos.</p>
        <div class="row">
          <button onClick={doExport}>Exportar</button>
          <label class="button">Importar<input type="file" accept="application/json" hidden onChange={(e) => { const el = e.target as HTMLInputElement; const f = el.files?.[0]; el.value = ''; if (f) { setMsg('Importando…'); doImport(f); } }} /></label>
        </div>
        {msg && <p class="small">{msg}</p>}
      </div>
      <button onClick={onGuide}>Como funciona o método</button>
      <div class="card small muted">
        <p>Base de puzzles do Lichess (CC0) de {st.manifest?.dbDate ?? '—'}.</p>
        <p>Peças: Lichess/cburnett (GPLv2+), Merida (Armando H. Marroquin, GPLv2+), Chessnut (Alexis Luengas, Apache 2.0), Fantasy e Celtic (Maurizio Monge, MIT).</p>
        <p>AIChess é software livre (GPL-3.0). <a href="https://github.com/JhosefBeirigo/AIChess" target="_blank" rel="noopener">Código-fonte</a>. Tabuleiro chessground e regras chessops, do Lichess.</p>
      </div>
    </div>
  );
}
