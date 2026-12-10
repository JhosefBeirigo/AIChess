// Currículo (§2.2). A ordem do array é a sequência de estudo.

export const DOUBLE = 'discoveredCheck+doubleCheck';
export const MIX = 'mix';

export interface Theme {
  key: string;
  label: string; // rótulo PT-BR claro; a UI mostra "rótulo · chave"
  block: 0 | 1 | 2 | 3 | 4;
  days: 3 | 5 | 7;
  rare?: boolean;
  mate?: boolean;
  preconditions: string;
}

const t = (
  key: string,
  label: string,
  block: Theme['block'],
  days: Theme['days'],
  preconditions: string,
  extra: Partial<Theme> = {},
): Theme => ({ key, label, block, days, preconditions, ...extra });

export const THEMES: Theme[] = [
  t('hangingPiece', 'Peça pendurada', 0, 3, 'Peça sem defensor ou atacada mais vezes do que defendida.'),
  t('mateIn1', 'Mate em 1', 0, 3, 'Rei sem casas de fuga; xeques disponíveis.', { mate: true }),
  t('fork', 'Garfo (duplo)', 1, 7, 'Dois alvos sem defesa (ou Rei + peça) no alcance de uma peça; Rei e Dama em casas da mesma cor (cavalo).'),
  t('pin', 'Cravada', 1, 7, 'Duas peças inimigas alinhadas; a de trás mais valiosa.'),
  t('skewer', 'Espeto', 1, 5, 'Alinhamento com a peça da frente mais valiosa (frequente com Rei em xeque).'),
  t('capturingDefender', 'Eliminação da defesa', 1, 5, 'Alvo defendido por uma única peça capturável.', { rare: true }),
  t('discoveredAttack', 'Ataque descoberto', 1, 7, 'Peça própria bloqueando a linha de uma peça de longo alcance; a que sai cria uma segunda ameaça.'),
  t('backRankMate', 'Mate na última fileira', 1, 5, 'Rei na 1ª/8ª fileira preso pelos próprios peões.', { mate: true }),
  t('mateIn2', 'Mate em 2', 1, 7, 'Xeque forçante que tira casas de fuga (sufocado, Anastasia, árabe).', { mate: true }),
  t(DOUBLE, 'Xeque duplo e descoberto', 2, 5, 'Ataque descoberto com xeque; no xeque duplo o Rei é obrigado a mover.', { rare: true }),
  t('xRayAttack', 'Ataque em raio X', 2, 5, 'Peça de longo alcance que age através de uma peça inimiga.', { rare: true }),
  t('trappedPiece', 'Peça presa', 2, 5, 'Peça sem casas seguras (bispo/cavalo na borda, dama infiltrada).'),
  t('attraction', 'Atração', 3, 5, 'Casa onde a peça inimiga (geralmente o Rei) fica vulnerável a garfo ou mate.'),
  t('deflection', 'Desvio e sobrecarga', 3, 7, 'Defensor com duas tarefas ou que pode ser forçado a sair.'),
  t('interference', 'Interferência', 3, 5, 'Duas peças inimigas que se defendem por uma linha onde se pode interpor.', { rare: true }),
  t('clearance', 'Desobstrução', 3, 5, 'Peça própria ocupando casa ou linha necessária para outra tática.'),
  t('intermezzo', 'Lance intermediário', 3, 5, 'Recaptura "óbvia" esperada; existe um lance forçante maior antes.'),
  t('quietMove', 'Lance silencioso', 4, 5, 'Ameaça imparável sem xeque nem captura.'),
  t('defensiveMove', 'Lance defensivo', 4, 5, 'Ameaça adversária concreta; só um lance segura.'),
  t('zugzwang', 'Zugzwang', 4, 5, 'Final com poucos lances legais; qualquer lance piora.'),
];

export const themeByKey = (key: string): Theme | undefined => THEMES.find((x) => x.key === key);

export const themeName = (key: string): string => {
  if (key === MIX) return 'Treino misto · mix';
  const th = themeByKey(key);
  return th ? `${th.label} · ${key}` : key;
};

/** Dias nominais de cada fase (§3.1). */
export function phaseDays(days: Theme['days']) {
  if (days === 7) return { immersion: 3, deepening: 2, consolidation: 2 };
  if (days === 5) return { immersion: 2, deepening: 2, consolidation: 1 };
  return { immersion: 2, deepening: 0, consolidation: 1 };
}
