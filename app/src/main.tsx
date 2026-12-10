import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { registerSW } from 'virtual:pwa-register';
import { store, useStore } from './store';
import { Progress, Settings, ThemeCard, Today, WoodpeckerView } from './ui/screens';
import { Train } from './ui/Train';
import { MethodGuide } from './ui/learn';
import './styles.css';
import { applyBoardTheme } from './ui/boardTheme';
import { requestPersistence } from './data/persist';

applyBoardTheme();

registerSW({ immediate: true });

type Tab = 'today' | 'progress' | 'woodpecker' | 'settings';

function App() {
  const st = useStore();
  const [tab, setTab] = useState<Tab>('today');
  const [training, setTraining] = useState(false);
  const [theme, setTheme] = useState<string | null>(null);
  const [guide, setGuide] = useState(() => !localStorage.getItem('aichess.onboarded'));

  useEffect(() => {
    store.init();
  }, []);

  // Botão "voltar" do Android: fecha o treino, o card de tema ou o guia, em vez de sair do app.
  // `pushed` diz se a entrada extra do histórico é nossa; não dá para confiar só em history.state
  // (o "avançar" do PC volta para ela sem nenhum overlay aberto).
  const overlay = training || !!theme || (guide && !!localStorage.getItem('aichess.onboarded'));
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
        // "voltar" com um overlay aberto
        pushed.current = false;
        setTraining(false);
        setTheme(null);
        setGuide((g) => (g && localStorage.getItem('aichess.onboarded') ? false : g));
      } else if (!pushed.current && history.state?.aichess) {
        // "avançar" (ou recarregar) caiu na entrada extra sem overlay: desfaz
        history.back();
      }
    };
    addEventListener('popstate', onPop);
    if (history.state?.aichess) history.back(); // recarregou a página com a entrada extra
    return () => removeEventListener('popstate', onPop);
  }, []);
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
          <WoodpeckerView />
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
