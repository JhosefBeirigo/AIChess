// Sincronização entre aparelhos por um Gist secreto do GitHub do próprio usuário (§4.5).
// Sem servidor: a API de Gists aceita CORS. O conteúdo é o backup (eventos + puzzles copiados),
// compactado com gzip. O merge é a união por id, então sincronizar é sempre seguro e idempotente.
import { exportBackup, type Backup } from './db';

const API = 'https://api.github.com';
const FILE = 'aichess-sync.txt';
const PREFIX = 'aichess-gz1:';
const STORAGE = 'aichess.sync';

export interface SyncConfig {
  token: string;
  gistId?: string;
  lastSync?: number;
  lastError?: string;
}

/** O token fica só neste aparelho (localStorage); nunca entra no backup nem no Gist. */
export const getSyncConfig = (): SyncConfig | null => {
  try {
    return JSON.parse(localStorage.getItem(STORAGE) ?? 'null');
  } catch {
    return null;
  }
};
export const setSyncConfig = (c: SyncConfig | null) =>
  c ? localStorage.setItem(STORAGE, JSON.stringify(c)) : localStorage.removeItem(STORAGE);

/** Link para criar um token clássico só com o escopo `gist`. */
export const TOKEN_URL = 'https://github.com/settings/tokens/new?scopes=gist&description=AIChess%20sync';

async function gh(token: string, path: string, init: RequestInit = {}): Promise<any> {
  let r: Response;
  try {
    r = await fetch(API + path, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      },
    });
  } catch {
    throw new Error('Sem conexão com o GitHub.');
  }
  if (r.status === 401) throw new Error('Token inválido ou expirado. Gere um novo token.');
  if (r.status === 403 || r.status === 404) {
    if (path.startsWith('/gists/') && r.status === 404) throw new GistMissing();
    throw new Error('O token não tem permissão de Gists (escopo "gist").');
  }
  if (!r.ok) throw new Error(`GitHub respondeu com erro ${r.status}.`);
  return r.json();
}

class GistMissing extends Error {}

async function gzipBase64(text: string): Promise<string> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return PREFIX + btoa(bin);
}

async function gunzipBase64(text: string): Promise<string> {
  if (!text.startsWith(PREFIX)) throw new Error('Arquivo de sincronização em formato desconhecido.');
  const bin = atob(text.slice(PREFIX.length).trim());
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).text();
}

async function findGist(token: string): Promise<string | undefined> {
  for (let page = 1; page <= 5; page++) {
    const list: { id: string; files: Record<string, unknown> }[] = await gh(token, `/gists?per_page=100&page=${page}`);
    const hit = list.find((g) => FILE in g.files);
    if (hit) return hit.id;
    if (list.length < 100) return undefined;
  }
  return undefined;
}

async function readRemote(token: string, gistId: string): Promise<Backup | null> {
  const gist = await gh(token, `/gists/${gistId}`);
  const file = gist.files?.[FILE];
  if (!file) return null;
  // arquivos grandes vêm truncados na API; o raw_url (com hash) devolve o conteúdo inteiro
  const content: string = file.truncated ? await (await fetch(file.raw_url)).text() : file.content;
  return JSON.parse(await gunzipBase64(content));
}

export interface SyncResult {
  added: number; // eventos novos trazidos de outro aparelho
  total: number;
}

/**
 * Baixa o progresso remoto, une com o local e envia a união.
 * `importBackup` é a mesma função da importação manual (valida e une por id).
 */
export async function syncNow(
  importBackup: (b: Backup) => Promise<number>,
  exportLocal: () => Promise<Backup> = exportBackup,
): Promise<SyncResult> {
  const cfg = getSyncConfig();
  if (!cfg?.token) throw new Error('Sincronização não configurada.');
  const token = cfg.token;
  let gistId = cfg.gistId ?? (await findGist(token));
  let added = 0;
  if (gistId) {
    try {
      const remote = await readRemote(token, gistId);
      if (remote) added = await importBackup(remote);
    } catch (e) {
      if (!(e instanceof GistMissing)) throw e;
      gistId = await findGist(token); // Gist apagado: procura outro ou cria
      if (gistId) {
        const remote = await readRemote(token, gistId);
        if (remote) added = await importBackup(remote);
      }
    }
  }
  const local = await exportLocal();
  const files = { [FILE]: { content: await gzipBase64(JSON.stringify(local)) } };
  if (gistId) {
    await gh(token, `/gists/${gistId}`, { method: 'PATCH', body: JSON.stringify({ files }) });
  } else {
    const created = await gh(token, '/gists', {
      method: 'POST',
      body: JSON.stringify({ description: 'AIChess: progresso sincronizado (não edite)', public: false, files }),
    });
    gistId = created.id as string;
  }
  setSyncConfig({ token, gistId, lastSync: Date.now() });
  return { added, total: local.events.length };
}

export { gzipBase64, gunzipBase64 };
