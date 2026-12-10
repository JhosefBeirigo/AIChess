import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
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
  const overlay = training || !!theme || (guide && !!localStorage.getItem('aichess.onboarded'));
  useEffect(() => {
    if (overlay && !history.state?.aichess) history.pushState({ aichess: 1 }, '');
    if (!overlay && history.state?.aichess) history.back();
  }, [overlay]);
  useEffect(() => {
    const onPop = () => {
      if (history.state?.aichess) return;
      setTraining(false);
      setTheme(null);
      setGuide((g) => (g && localStorage.getItem('aichess.onboarded') ? false : g));
    };
    addEventListener('popstate', onPop);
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
