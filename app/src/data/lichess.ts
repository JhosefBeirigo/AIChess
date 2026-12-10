// Rating de puzzles pela API pública do Lichess (sem login; a API aceita CORS).

export interface LichessPuzzleRating {
  username: string;
  rating: number;
  rd: number;
  games: number;
  provisional: boolean;
}

const USERNAME = /^[A-Za-z0-9][A-Za-z0-9_-]{1,29}$/;

export async function fetchPuzzleRating(username: string): Promise<LichessPuzzleRating> {
  const name = username.trim();
  if (!USERNAME.test(name)) throw new Error('Nome de usuário do Lichess inválido.');
  let r: Response;
  try {
    r = await fetch(`https://lichess.org/api/user/${encodeURIComponent(name)}`, { headers: { Accept: 'application/json' } });
  } catch {
    throw new Error('Sem conexão com o Lichess.');
  }
  if (r.status === 404) throw new Error(`Usuário "${name}" não encontrado no Lichess.`);
  if (r.status === 429) throw new Error('O Lichess pediu para esperar um minuto antes de tentar de novo.');
  if (!r.ok) throw new Error(`O Lichess respondeu com erro ${r.status}.`);
  const data = await r.json();
  if (data.disabled) throw new Error('Esta conta do Lichess está desativada.');
  const puzzle = data.perfs?.puzzle;
  if (!puzzle || !puzzle.games) throw new Error(`${data.username ?? name} ainda não tem rating de puzzles no Lichess.`);
  // No Lichess, rating com RD > 110 aparece com "?" (provisório)
  return { username: data.username ?? name, rating: puzzle.rating, rd: puzzle.rd, games: puzzle.games, provisional: puzzle.rd > 110 };
}
