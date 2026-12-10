// Estado da aplicação: log de eventos + fold + pacotes carregados.
import { useEffect, useState } from 'preact/hooks';
import { apply, fold, type State } from './core/fold';
import { nextAuto } from './core/orchestrate';
import { tzOffsetNow } from './core/rules';
import type { Packs } from './core/selector';
import type { AppEvent, EventBody, Manifest, Puzzle } from './core/types';
import * as db from './data/db';
import { loadManifest, loadPack } from './data/packs';

class Store {
  events: AppEvent[] = [];
  state: State = fold([]);
  manifest: Manifest | null = null;
  packs: Packs = {};
  lookup = new Map<string, Puzzle>();
  error: string | null = null;
  ready = false;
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
      navigator.storage?.persist?.().catch(() => {});
      const [events, puzzles] = await Promise.all([db.allEvents(), db.allPuzzles()]);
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
    const e = await db.append(body);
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
      if (!a) return;
      if (a.kind === 'needPack') await this.ensurePack(a.theme);
      else await this.emit(a.body, a.copy);
    }
  }

  async importBackup(b: db.Backup) {
    const added = await db.importBackup(b);
    this.events = await db.allEvents();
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
