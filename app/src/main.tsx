import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { registerSW } from 'virtual:pwa-register';
import { store, useStore } from './store';
import { Progress, Settings, ThemeCard, Today, WoodpeckerView } from './ui/screens';
import { Train } from './ui/Train';
import { MethodGuide } from './ui/learn';
import './styles.css';
import { applyBoardTheme } from './ui/boardTheme';

applyBoardTheme();

registerSW({ immediate: true });

type Tab = 'today' | 'progress' | 'woodpecker' | 'settings';

const isIOS = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () =>
  matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

function InstallIOS() {
  return (
    <div class="card">
      <h2>Instale o AIChess</h2>
      <p>No iPhone, o Safari apaga os dados de sites depois de 7 dias sem uso. Para não perder seu progresso, o treino só roda com o app instalado:</p>
      <ol>
        <li>Toque em <strong>Compartilhar</strong> (quadrado com seta).</li>
        <li>Escolha <strong>Adicionar à Tela de Início</strong>.</li>
        <li>Abra o AIChess pelo ícone.</li>
      </ol>
    </div>
  );
}

function App() {
  const st = useStore();
  const [tab, setTab] = useState<Tab>('today');
  const [training, setTraining] = useState(false);
  const [theme, setTheme] = useState<string | null>(null);
  const [guide, setGuide] = useState(() => !localStorage.getItem('aichess.onboarded'));

  useEffect(() => {
    store.init();
  }, []);

  if (isIOS() && !standalone()) return <main><InstallIOS /></main>;
  if (!st.ready) return <main class="center muted">Carregando…</main>;
  if (st.error) return <main><div class="card bad">Erro: {st.error}</div></main>;
  if (guide)
    return (
      <main>
        <MethodGuide
          doneLabel={st.state.ratingKnown ? 'Fechar' : 'Começar'}
          onDone={() => { localStorage.setItem('aichess.onboarded', '1'); setGuide(false); }}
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
