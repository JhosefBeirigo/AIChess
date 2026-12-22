import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { registerSW } from 'virtual:pwa-register';
import { store, useStore } from './store';
import { Progress, Settings, ThemeCard, Today } from './ui/screens';
import { WoodpeckerView } from './ui/woodpecker';
import { Train } from './ui/Train';
import { MethodGuide } from './ui/learn';
import './styles.css';
import { applyBoardTheme, applyPieceSet } from './ui/boardTheme';
import { requestPersistence } from './data/persist';

applyBoardTheme();
applyPieceSet();

registerSW({ immediate: true });

type Tab = 'today' | 'progress' | 'woodpecker' | 'settings';

function App() {
  const st = useStore();
  const [tab, setTab] = useState<Tab>('today');
  const [training, setTraining] = useState(false);
  const [theme, setTheme] = useState<string | null>(null);
  const [guide, setGuide] = useState(() => !localStorage.getItem('aichess.onboarded'));

  useEffect(() => {
    // depois de um recomeço do programa (versão nova do método), o guia volta a aparecer
    store.init().then(() => {
      if (!localStorage.getItem('aichess.onboarded')) setGuide(true);
    });
  }, []);

  // Botão "voltar" do Android: fecha o que estiver por cima (treino, tema, guia) e, numa aba
  // que não seja Hoje, volta para Hoje; só sai do app a partir de Hoje.
  // Uma única entrada extra no histórico; `pushed` diz se ela é nossa (não dá para confiar só em
  // history.state: o "avançar" do PC volta para ela sem nada aberto).
  const guideOverlay = guide && !!localStorage.getItem('aichess.onboarded');
  const overlay = training || !!theme || guideOverlay || tab !== 'today';
  const view = useRef({ training, theme, guideOverlay, tab });
  view.current = { training, theme, guideOverlay, tab };
  const pushed = useRef(false);
  useEffect(() => {
    if (overlay && !pushed.current) {
      history.pushState({ aichess: 1 }, '');
      pushed.current = true;
    } else if (!overlay && pushed.current) {
      pushed.current = false;
      history.back();
    }
  }, [overlay]);
  useEffect(() => {
    const onPop = () => {
      if (pushed.current && !history.state?.aichess) {
        // "voltar" com algo aberto: fecha só a camada de cima
        pushed.current = false;
        const v = view.current;
        let rest: boolean;
        if (v.training && store.puzzleActive) {
          // puzzle em andamento: mantém a sessão e pede confirmação (o Train mostra a pergunta)
          history.pushState({ aichess: 1 }, '');
          pushed.current = true;
          dispatchEvent(new Event('aichess:exit-request'));
          return;
        }
        if (v.training) {
          setTraining(false);
          rest = !!v.theme || v.guideOverlay || v.tab !== 'today';
        } else if (v.theme) {
          setTheme(null);
          rest = v.guideOverlay || v.tab !== 'today';
        } else if (v.guideOverlay) {
          setGuide(false);
          rest = v.tab !== 'today';
        } else {
          setTab('today');
          rest = false;
        }
        if (rest) {
          history.pushState({ aichess: 1 }, '');
          pushed.current = true;
        }
      } else if (!pushed.current && history.state?.aichess) {
        // "avançar" (ou recarregar) caiu na entrada extra sem nada aberto: desfaz
        history.back();
      }
    };
    addEventListener('popstate', onPop);
    if (history.state?.aichess) history.back(); // recarregou a página com a entrada extra
    return () => removeEventListener('popstate', onPop);
  }, []);
  // PC: Enter na tela Hoje começa a sessão
  useEffect(() => {
    if (training || theme || guide || tab !== 'today') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
      const t = e.target instanceof HTMLElement ? e.target : null;
      if (t?.closest('input, textarea, select, label')) return;
      // botão focado pelo teclado (Tab) fica com o Enter; foco deixado por clique de mouse não conta
      if (t?.closest('button, a') && t.matches(':focus-visible')) return;
      const b = document.querySelector('[data-start]') as HTMLButtonElement | null;
      if (b) {
        e.preventDefault();
        b.click();
      }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [training, theme, guide, tab]);
  if (!st.ready) return <main class="center muted">Carregando…</main>;
  if (st.error) return <main><div class="card bad">Erro: {st.error}</div></main>;
  if (guide)
    return (
      <main>
        <MethodGuide
          doneLabel={st.state.ratingKnown ? 'Fechar' : 'Começar'}
          onDone={() => {
            if (!localStorage.getItem('aichess.onboarded')) requestPersistence();
            localStorage.setItem('aichess.onboarded', '1');
            setGuide(false);
          }}
        />
      </main>
    );
  if (training) return <main><Train onExit={() => setTraining(false)} /></main>;

  const openTheme = async (k: string) => {
    await store.ensurePack(k).catch(() => {});
    setTheme(k);
  };

  return (
    <>
      <main>
        {theme ? (
          <ThemeCard theme={theme} onBack={() => setTheme(null)} />
        ) : tab === 'today' ? (
          <Today onTrain={() => setTraining(true)} onTheme={openTheme} />
        ) : tab === 'progress' ? (
          <Progress onTheme={openTheme} />
        ) : tab === 'woodpecker' ? (
          <WoodpeckerView onTrain={() => setTraining(true)} />
        ) : (
          <Settings onGuide={() => setGuide(true)} />
        )}
      </main>
      <nav>
        {([['today', 'Hoje'], ['progress', 'Progresso'], ['woodpecker', 'Woodpecker'], ['settings', 'Config.']] as [Tab, string][]).map(([k, l]) => (
          <button class={tab === k && !theme ? 'on' : ''} onClick={() => { setTheme(null); setTab(k); }}>{l}</button>
        ))}
      </nav>
    </>
  );
}

render(<App />, document.getElementById('app')!);
