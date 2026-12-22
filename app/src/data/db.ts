// IndexedDB: log de eventos imutável, cópia dos puzzles usados e cache derivado (§4.4).
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { uuid } from '../core/uuid';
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
    id = uuid();
    await d.put('meta', id, 'deviceId');
  }
  return id;
}

export const allEvents = async () => (await db()).getAll('events');
export const allPuzzles = async () => (await db()).getAll('puzzles');

export async function append(body: EventBody, ts = Date.now()): Promise<AppEvent> {
  const event = { id: uuid(), deviceId: await deviceId(), ts, ...body } as AppEvent;
  await (await db()).add('events', event);
  return event;
}

/** Apaga eventos do log (recomeço do programa: os do programa antigo saem do aparelho). */
export async function deleteEvents(ids: string[]) {
  if (!ids.length) return;
  const tx = (await db()).transaction('events', 'readwrite');
  await Promise.all([...ids.map((id) => tx.store.delete(id)), tx.done]);
}

export const clearPuzzles = async () => (await db()).clear('puzzles');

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

const EVENT_TYPES = new Set([
  'attempt', 'errorTagged', 'settingSet', 'placementDone', 'woodpeckerCreated',
  'woodpeckerCycleDone', 'puzzleExcluded', 'themeStarted', 'phaseDecision', 'introSeen', 'programReset', 'woodpeckerSkipped',
]);

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

const validAttempt = (p: Record<string, unknown>) =>
  typeof p.puzzleId === 'string' && typeof p.theme === 'string' && typeof p.success === 'boolean' &&
  Number.isFinite(p.timeMs) && Number.isFinite(p.tzOffset) && Number.isFinite(p.puzzleRating) && Array.isArray(p.v);

/** Checagem estrutural mínima, para que um arquivo malformado não corrompa o log. */
export function validEvent(e: unknown): e is AppEvent {
  return (
    isObj(e) && typeof e.id === 'string' && typeof e.deviceId === 'string' && Number.isFinite(e.ts) &&
    typeof e.type === 'string' && EVENT_TYPES.has(e.type) && isObj(e.payload) &&
    (e.type !== 'attempt' || validAttempt(e.payload))
  );
}

const validPuzzle = (p: unknown): p is Puzzle =>
  isObj(p) && typeof p.id === 'string' && typeof p.fen === 'string' && typeof p.moves === 'string' &&
  Number.isFinite(p.rating) && Array.isArray(p.v);

/** Merge = união por id (§4.5). Devolve quantos eventos novos entraram. */
export async function importBackup(b: Backup): Promise<number> {
  if (!isObj(b) || b.app !== 'aichess' || !Array.isArray(b.events)) throw new Error('Arquivo de backup inválido');
  const bad = b.events.filter((e) => !validEvent(e)).length;
  if (bad) throw new Error(`Backup recusado: ${bad} evento(s) malformado(s). Nada foi importado.`);
  if (b.puzzles !== undefined && (!Array.isArray(b.puzzles) || !b.puzzles.every(validPuzzle)))
    throw new Error('Backup recusado: puzzles malformados. Nada foi importado.');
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
