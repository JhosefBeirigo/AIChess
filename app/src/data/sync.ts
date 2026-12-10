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
  if ((r.status === 403 || r.status === 429) && r.headers.get('x-ratelimit-remaining') === '0')
    throw new Error('Limite de requisições do GitHub atingido. Tente de novo mais tarde.');
  if (r.status === 403 || r.status === 404) {
    if (path.startsWith('/gists/') && r.status === 404) throw new GistMissing();
    throw new Error('O token não tem permissão de Gists (escopo "gist").');
  }
  if (!r.ok) throw new Error(`GitHub respondeu com erro ${r.status}.`);
  return r.json();
}

class GistMissing extends Error {}

function requireCompression() {
  if (typeof CompressionStream === 'undefined' || typeof DecompressionStream === 'undefined')
    throw new Error('Este navegador não suporta a sincronização (no iPhone, requer iOS 16.4 ou mais recente).');
}

async function gzipBase64(text: string): Promise<string> {
  requireCompression();
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return PREFIX + btoa(bin);
}

async function gunzipBase64(text: string): Promise<string> {
  requireCompression();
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

interface Remote {
  backup: Backup | null;
  version: string | null; // versão do Gist (history[0]) no momento da leitura
}

async function readRemote(token: string, gistId: string): Promise<Remote> {
  const gist = await gh(token, `/gists/${gistId}`);
  const version: string | null = gist.history?.[0]?.version ?? gist.updated_at ?? null;
  const file = gist.files?.[FILE];
  if (!file) return { backup: null, version };
  let content: string = file.content;
  // arquivos grandes vêm truncados na API; o raw_url (com hash) devolve o conteúdo inteiro
  if (file.truncated) {
    const r = await fetch(file.raw_url).catch(() => null);
    if (!r?.ok) throw new Error('Não foi possível baixar o progresso sincronizado do GitHub.');
    content = await r.text();
  }
  return { backup: JSON.parse(await gunzipBase64(content)), version };
}

async function remoteVersion(token: string, gistId: string): Promise<string | null> {
  const gist = await gh(token, `/gists/${gistId}`);
  return gist.history?.[0]?.version ?? gist.updated_at ?? null;
}

export interface SyncResult {
  added: number; // eventos novos trazidos de outro aparelho
  total: number;
}

/** Grava a config só se a sincronização não foi desconectada (ou trocada) enquanto rodava. */
function saveIfStillConnected(token: string, patch: Partial<SyncConfig>) {
  const now = getSyncConfig();
  if (now?.token === token) setSyncConfig({ ...now, ...patch });
}

/**
 * Baixa o progresso remoto, une com o local e envia a união.
 * `importBackup` é a mesma função da importação manual (valida e une por id).
 * Antes de enviar, confere se o Gist mudou desde a leitura (outro aparelho sincronizou no meio);
 * se mudou, lê e une de novo, para não apagar os eventos do outro aparelho.
 */
export async function syncNow(
  importBackup: (b: Backup) => Promise<number>,
  exportLocal: () => Promise<Backup> = exportBackup,
): Promise<SyncResult> {
  const cfg = getSyncConfig();
  if (!cfg?.token) throw new Error('Sincronização não configurada.');
  const token = cfg.token;
  requireCompression();
  let gistId = cfg.gistId ?? (await findGist(token));
  let added = 0;
  for (let attempt = 0; attempt < 3; attempt++) {
    let version: string | null = null;
    if (gistId) {
      let remote: Remote;
      try {
        remote = await readRemote(token, gistId);
      } catch (e) {
        if (!(e instanceof GistMissing)) throw e;
        gistId = await findGist(token); // Gist apagado: procura outro ou cria
        if (!gistId) continue;
        remote = await readRemote(token, gistId);
      }
      version = remote.version;
      if (remote.backup) added += await importBackup(remote.backup);
    }
    const local = await exportLocal();
    const files = { [FILE]: { content: await gzipBase64(JSON.stringify(local)) } };
    if (gistId) {
      if (version !== null && (await remoteVersion(token, gistId)) !== version) continue; // mudou: une de novo
      await gh(token, `/gists/${gistId}`, { method: 'PATCH', body: JSON.stringify({ files }) });
    } else {
      // primeira conexão: outro aparelho pode ter criado o Gist há pouco
      const existing = await findGist(token);
      if (existing) {
        gistId = existing;
        continue;
      }
      const created = await gh(token, '/gists', {
        method: 'POST',
        body: JSON.stringify({ description: 'AIChess: progresso sincronizado (não edite)', public: false, files }),
      });
      gistId = created.id as string;
    }
    saveIfStillConnected(token, { gistId, lastSync: Date.now(), lastError: undefined });
    return { added, total: local.events.length };
  }
  throw new Error('Outro aparelho está sincronizando ao mesmo tempo. Tente de novo em instantes.');
}

export { saveIfStillConnected };
export { gzipBase64, gunzipBase64 };
