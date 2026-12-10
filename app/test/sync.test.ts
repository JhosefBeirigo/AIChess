// Sincronização contra uma API de Gists falsa em memória (nenhuma chamada real ao GitHub).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Backup } from '../src/data/db';
import { getSyncConfig, gunzipBase64, gzipBase64, setSyncConfig, syncNow } from '../src/data/sync';

const store: Record<string, string> = {};
const gists = new Map<string, Record<string, { content: string }>>();
const versions = new Map<string, number>();
let nextId = 1;

function fakeFetch(url: string, init: RequestInit = {}) {
  const u = new URL(url);
  const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
  const auth = (init.headers as Record<string, string> | undefined)?.Authorization;
  if (auth !== 'Bearer t0k') return json({ message: 'Bad credentials' }, 401);
  if (u.pathname === '/gists' && (!init.method || init.method === 'GET'))
    return json([...gists].map(([id, files]) => ({ id, files: Object.fromEntries(Object.keys(files).map((k) => [k, {}])) })));
  if (u.pathname === '/gists' && init.method === 'POST') {
    const id = `g${nextId++}`;
    gists.set(id, JSON.parse(init.body as string).files);
    versions.set(id, 1);
    return json({ id }, 201);
  }
  const id = u.pathname.split('/')[2];
  if (!gists.has(id)) return json({ message: 'Not Found' }, 404);
  if (init.method === 'PATCH') {
    Object.assign(gists.get(id)!, JSON.parse(init.body as string).files);
    versions.set(id, (versions.get(id) ?? 0) + 1);
    return json({ id });
  }
  const files = Object.fromEntries(Object.entries(gists.get(id)!).map(([k, f]) => [k, { content: f.content, truncated: false }]));
  return json({ id, files, history: [{ version: `v${versions.get(id)}` }] });
}

const backup = (ids: string[]): Backup => ({
  app: 'aichess', format: 1, exportedAt: '', puzzles: [],
  events: ids.map((id, i) => ({ id, deviceId: 'd', ts: i, type: 'settingSet', payload: { key: 'ceilingMin', value: 60 } })),
});

/** Um "aparelho": log local em memória com merge por id, como o IndexedDB. */
function device(ids: string[]) {
  const local = new Map(backup(ids).events.map((e) => [e.id, e]));
  return {
    ids: () => [...local.keys()].sort(),
    importBackup: async (b: Backup) => {
      let added = 0;
      for (const e of b.events) if (!local.has(e.id)) { local.set(e.id, e); added++; }
      return added;
    },
    exportLocal: async (): Promise<Backup> => ({ ...backup([]), events: [...local.values()] }),
  };
}

beforeEach(() => {
  gists.clear();
  versions.clear();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store[k] ?? null,
    setItem: (k: string, v: string) => (store[k] = v),
    removeItem: (k: string) => delete store[k],
  });
  vi.stubGlobal('fetch', vi.fn(fakeFetch));
});
afterEach(() => vi.unstubAllGlobals());

describe('sincronização por Gist', () => {
  it('gzip + base64 ida e volta', async () => {
    const text = JSON.stringify(backup(Array.from({ length: 500 }, (_, i) => `e${i}`)));
    const packed = await gzipBase64(text);
    expect(packed.length).toBeLessThan(text.length / 3);
    expect(await gunzipBase64(packed)).toBe(text);
  });

  it('dois aparelhos convergem para a união, e o 2º acha o Gist sozinho', async () => {
    const pc = device(['a', 'b']);
    const phone = device(['c']);
    setSyncConfig({ token: 't0k' });
    expect(await syncNow(pc.importBackup, pc.exportLocal)).toEqual({ added: 0, total: 2 });
    expect(gists.size).toBe(1);

    // celular: mesmo token, sem gistId salvo
    setSyncConfig({ token: 't0k' });
    expect(await syncNow(phone.importBackup, phone.exportLocal)).toEqual({ added: 2, total: 3 });
    expect(gists.size).toBe(1);
    expect(phone.ids()).toEqual(['a', 'b', 'c']);

    // PC de novo: recebe o que veio do celular
    expect((await syncNow(pc.importBackup, pc.exportLocal)).added).toBe(1);
    expect(pc.ids()).toEqual(['a', 'b', 'c']);
    expect(getSyncConfig()?.lastSync).toBeTypeOf('number');
  });

  it('corrida: outro aparelho sincroniza entre a leitura e o envio, e nada se perde', async () => {
    const a = device(['a']);
    const b = device(['b']);
    setSyncConfig({ token: 't0k' });
    await syncNow(a.importBackup, a.exportLocal); // cria o Gist com 'a'
    let raced = false;
    const racyImport = async (backup: Backup) => {
      const n = await a.importBackup(backup);
      if (!raced) {
        raced = true;
        await syncNow(b.importBackup, b.exportLocal); // B envia {a, b} no meio da sincronização de A
      }
      return n;
    };
    await syncNow(racyImport, a.exportLocal);
    const final = device([]);
    await syncNow(final.importBackup, final.exportLocal);
    expect(final.ids()).toEqual(['a', 'b']);
    expect(a.ids()).toEqual(['a', 'b']);
  });

  it('desconectar durante a sincronização não é desfeito', async () => {
    const d = device(['a']);
    setSyncConfig({ token: 't0k' });
    await syncNow(async (b) => {
      setSyncConfig(null); // usuário desconectou no meio
      return d.importBackup(b);
    }, d.exportLocal).catch(() => {});
    setSyncConfig({ token: 't0k' });
    await syncNow(async (b) => {
      setSyncConfig(null);
      return d.importBackup(b);
    }, d.exportLocal);
    expect(getSyncConfig()).toBeNull();
  });

  it('token inválido dá mensagem clara', async () => {
    setSyncConfig({ token: 'errado' });
    const d = device([]);
    await expect(syncNow(d.importBackup, d.exportLocal)).rejects.toThrow('Token inválido');
  });

  it('Gist apagado: cria outro', async () => {
    const d = device(['a']);
    setSyncConfig({ token: 't0k', gistId: 'sumiu' });
    await syncNow(d.importBackup, d.exportLocal);
    expect(gists.size).toBe(1);
    expect(getSyncConfig()?.gistId).not.toBe('sumiu');
  });
});
