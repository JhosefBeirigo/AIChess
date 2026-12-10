// Carrega os pacotes de puzzles publicados junto com o app (§4.3).
import type { Manifest, Puzzle } from '../core/types';

const base = `${import.meta.env.BASE_URL}packs/`;

export async function loadManifest(): Promise<Manifest> {
  const r = await fetch(`${base}manifest.json`, { cache: 'no-cache' });
  if (!r.ok) throw new Error('Pacotes de puzzles indisponíveis');
  return r.json();
}

interface PackFile {
  fields: string[];
  rows: unknown[][];
}

export function decode(file: PackFile): Puzzle[] {
  const idx = Object.fromEntries(file.fields.map((f, i) => [f, i]));
  return file.rows.map((r) => ({
    id: r[idx.id] as string,
    fen: r[idx.fen] as string,
    moves: r[idx.moves] as string,
    rating: r[idx.rating] as number,
    plays: r[idx.plays] as number,
    len: r[idx.len] as number,
    prof: r[idx.prof] as Puzzle['prof'],
    tags: r[idx.tags] as string[],
    v: r[idx.v] as Puzzle['v'],
  }));
}

const cache = new Map<string, Promise<Puzzle[]>>();

export function loadPack(manifest: Manifest, theme: string): Promise<Puzzle[]> {
  const entry = manifest.themes[theme];
  if (!entry) return Promise.reject(new Error(`Pacote ausente: ${theme}`));
  const key = `${manifest.version}/${theme}`;
  if (!cache.has(key)) {
    const url = `${base}${encodeURIComponent(entry.file)}?v=${manifest.version}`;
    const p = fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(`Falha ao baixar ${entry.file}`);
        return r.json();
      })
      .then(decode);
    p.catch(() => cache.delete(key));
    cache.set(key, p);
  }
  return cache.get(key)!;
}
