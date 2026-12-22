// Estado da aplicação: log de eventos + fold + pacotes carregados.
import { useEffect, useState } from 'preact/hooks';
import { MIX, THEMES } from './core/curriculum';
import { activeEvents, apply, fold, hadOldProgress, legacyCount, needsReset, PROGRAM_VERSION, referencedPuzzleIds, resetTs, type State } from './core/fold';
import { nextAuto } from './core/orchestrate';
import { tzOffsetNow } from './core/rules';
import type { Packs } from './core/selector';
import type { AppEvent, EventBody, Manifest, Puzzle } from './core/types';
import * as db from './data/db';
import { loadManifest, loadPack } from './data/packs';
import { getSyncConfig, saveIfStillConnected, syncNow, type SyncResult } from './data/sync';

/** localStorage: aviso único na tela Hoje de que o progresso recomeçou com o método novo. */
export const RESET_NOTICE_KEY = 'aichess.resetNotice';

class Store {
  events: AppEvent[] = [];
  state: State = fold([]);
  manifest: Manifest | null = null;
  packs: Packs = {};
  lookup = new Map<string, Puzzle>();
  error: string | null = null;
  ready = false;
  private lastTs = 0;
  syncing = false;
  /** Sessão de treino aberta: a sincronização espera, para não refazer o estado no meio de um puzzle. */
  training = false;
  /** há um puzzle em andamento no treino (sair pede confirmação) */
  puzzleActive = false;
  syncMsg = '';
  private listeners = new Set<() => void>();

  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  notify() {
    this.listeners.forEach((fn) => fn());
  }

  async init() {
    try {
      await this.resetIfOldProgram();
      const [events, puzzles] = await Promise.all([this.loadEvents(), db.allPuzzles()]);
      this.events = events;
      puzzles.forEach((p) => this.lookup.set(p.id, p));
      this.state = fold(events);
      this.manifest = await loadManifest();
      await this.runAuto();
    } catch (e) {
      this.error = (e as Error).message;
    }
    this.ready = true;
    this.notify();
    this.sync().catch(() => {});
  }

  /**
   * Primeira abertura da versão nova do programa neste aparelho: grava o recomeço. O fold passa a
   * ignorar o que veio antes (activeEvents) e `loadEvents` apaga esses eventos do aparelho. O guia
   * do método volta a aparecer, porque o método mudou.
   */
  private async resetIfOldProgram() {
    const [events, me] = await Promise.all([db.allEvents(), db.deviceId()]);
    if (!needsReset(events, me)) return;
    await db.clearPuzzles();
    await db.append({ type: 'programReset', payload: { version: PROGRAM_VERSION } }, resetTs(events, Date.now()));
    localStorage.removeItem('aichess.onboarded');
    // quem já usava o app vê na tela Hoje por que o progresso recomeçou
    if (hadOldProgress(events)) localStorage.setItem(RESET_NOTICE_KEY, '1');
  }

  /** Lê o log, apaga os eventos do programa antigo (inclusive os que a sincronização trouxe de volta). */
  private async loadEvents() {
    const all = await db.allEvents();
    const active = activeEvents(all);
    if (active.length < all.length) {
      const keep = new Set(active.map((e) => e.id));
      await db.deleteEvents(all.filter((e) => !keep.has(e.id)).map((e) => e.id));
    }
    this.lastTs = all.reduce((m, e) => Math.max(m, e.ts), this.lastTs);
    return active;
  }

  /** Sincroniza com o Gist, se configurado. Erros ficam em `syncMsg` (não interrompem o treino). */
  async sync(): Promise<SyncResult | null> {
    const cfg = getSyncConfig();
    if (this.syncing || this.training || !cfg?.token) return null;
    this.syncing = true;
    this.syncMsg = 'Sincronizando…';
    this.notify();
    try {
      const r = await syncNow(
        (b) => this.importBackup(b),
        async () => {
          // só os puzzles que o outro aparelho precisa (fichas, reteste, exemplos); o resto vem dos pacotes
          const b = await db.exportBackup();
          const keep = referencedPuzzleIds(this.state);
          return { ...b, puzzles: b.puzzles.filter((p) => keep.has(p.id)) };
        },
      );
      this.syncMsg = r.added ? `Sincronizado: ${r.added} eventos novos de outro aparelho.` : 'Sincronizado.';
      return r;
    } catch (e) {
      const msg = (e as Error).message;
      saveIfStillConnected(cfg.token, { lastError: msg });
      this.syncMsg = `Falha na sincronização: ${msg}`;
      throw e;
    } finally {
      this.syncing = false;
      this.notify();
    }
  }

  /**
   * Baixa em segundo plano os pacotes que o treino pode pedir em seguida, para que fiquem
   * no cache do Service Worker e a sessão funcione offline.
   */
  prefetch() {
    if (!this.manifest) return;
    const s = this.state;
    const current = s.progress?.start.theme ?? s.repeat?.theme ?? THEMES[s.themeIndex]?.key;
    const idx = THEMES.findIndex((t) => t.key === current);
    const wanted = new Set([MIX, 'defensiveMove', ...Object.keys(s.done)]);
    // tema atual e os dois seguintes, para o modo offline não travar na troca de tema
    if (idx >= 0) THEMES.slice(idx, idx + 3).forEach((t) => wanted.add(t.key));
    if (s.woodpecker) THEMES.filter((t) => t.block === s.woodpecker!.block).forEach((t) => wanted.add(t.key));
    for (const k of wanted) if (this.manifest.themes[k]) this.ensurePack(k).catch(() => {});
  }

  async ensurePack(theme: string): Promise<Puzzle[]> {
    if (!this.packs[theme]) this.packs[theme] = await loadPack(this.manifest!, theme);
    return this.packs[theme];
  }

  /** Copia os puzzles usados para o dispositivo (revisão e Woodpecker não dependem do pacote). */
  async copy(puzzles: Puzzle[]) {
    const fresh = puzzles.filter((p) => !this.lookup.has(p.id) || p.theme);
    if (!fresh.length) return;
    fresh.forEach((p) => this.lookup.set(p.id, p));
    await db.savePuzzles(fresh);
  }

  async emit(body: EventBody, copy?: Puzzle[]): Promise<AppEvent> {
    if (copy) await this.copy(copy);
    // ts estritamente crescente: o fold ordena por (ts, id) e deve reproduzir a ordem de emissão
    this.lastTs = Math.max(Date.now(), this.lastTs + 1);
    const e = await db.append(body, this.lastTs);
    this.events.push(e);
    this.state = apply(this.state, e);
    this.notify();
    return e;
  }

  /** Aplica decisões automáticas até o estado ficar estável. */
  async runAuto() {
    if (!this.manifest) return;
    for (let i = 0; i < 20; i++) {
      const a = nextAuto(this.state, this.manifest, this.packs, Math.random, tzOffsetNow());
      if (!a) break;
      if (a.kind === 'needPack') await this.ensurePack(a.theme);
      else await this.emit(a.body, a.copy);
    }
    this.prefetch();
  }

  /** Importação manual: eventos novos e quantos do backup são do programa antigo (não valem). */
  async importBackupDetailed(b: db.Backup): Promise<{ added: number; legacy: number }> {
    const added = await this.importBackup(b);
    return { added, legacy: legacyCount(b.events ?? [], this.events) };
  }

  async importBackup(b: db.Backup) {
    const before = this.events.length;
    await db.importBackup(b);
    this.events = await this.loadEvents();
    const added = Math.max(0, this.events.length - before);
    (await db.allPuzzles()).forEach((p) => this.lookup.set(p.id, p));
    this.state = fold(this.events);
    await this.runAuto();
    this.notify();
    return added;
  }
}

export const store = new Store();

export function useStore(): Store {
  const [, set] = useState(0);
  useEffect(() => store.subscribe(() => set((n) => n + 1)), []);
  return store;
}
