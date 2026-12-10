// IndexedDB: log de eventos imutável, cópia dos puzzles usados e cache derivado (§4.4).
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { AppEvent, EventBody, Puzzle } from '../core/types';

interface Schema extends DBSchema {
  events: { key: string; value: AppEvent };
  puzzles: { key: string; value: Puzzle };
  meta: { key: string; value: unknown };
}

let dbp: Promise<IDBPDatabase<Schema>> | null = null;
const db = () =>
  (dbp ??= openDB<Schema>('aichess', 1, {
    upgrade(d) {
      d.createObjectStore('events', { keyPath: 'id' });
      d.createObjectStore('puzzles', { keyPath: 'id' });
      d.createObjectStore('meta');
    },
  }));

export async function deviceId(): Promise<string> {
  const d = await db();
  let id = (await d.get('meta', 'deviceId')) as string | undefined;
  if (!id) {
    id = crypto.randomUUID();
    await d.put('meta', id, 'deviceId');
  }
  return id;
}

export const allEvents = async () => (await db()).getAll('events');
export const allPuzzles = async () => (await db()).getAll('puzzles');

export async function append(body: EventBody, ts = Date.now()): Promise<AppEvent> {
  const event = { id: crypto.randomUUID(), deviceId: await deviceId(), ts, ...body } as AppEvent;
  await (await db()).add('events', event);
  return event;
}

export async function savePuzzles(puzzles: Puzzle[]) {
  const tx = (await db()).transaction('puzzles', 'readwrite');
  await Promise.all([...puzzles.map((p) => tx.store.put(p)), tx.done]);
}

export interface Backup {
  app: 'aichess';
  format: 1;
  exportedAt: string;
  events: AppEvent[];
  puzzles: Puzzle[];
}

export async function exportBackup(): Promise<Backup> {
  return { app: 'aichess', format: 1, exportedAt: new Date().toISOString(), events: await allEvents(), puzzles: await allPuzzles() };
}

/** Merge = união por id (§4.5). Devolve quantos eventos novos entraram. */
export async function importBackup(b: Backup): Promise<number> {
  if (b.app !== 'aichess' || !Array.isArray(b.events)) throw new Error('Arquivo de backup inválido');
  const d = await db();
  const tx = d.transaction(['events', 'puzzles'], 'readwrite');
  let added = 0;
  for (const e of b.events) {
    if (!(await tx.objectStore('events').get(e.id))) {
      await tx.objectStore('events').put(e);
      added++;
    }
  }
  for (const p of b.puzzles ?? []) await tx.objectStore('puzzles').put(p);
  await tx.done;
  return added;
}
