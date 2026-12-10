// Preferências do aparelho (localStorage): conforto de uso, fora do log de eventos e da sincronização.

const KEY = 'aichess.prefs';

export interface Prefs {
  /** sons de lance, captura, xeque, acerto e erro */
  sound: boolean;
  /** 'wood': batidas de madeira (padrão); 'simple': sons discretos da primeira versão */
  soundStyle: 'wood' | 'simple';
  /** após acertar, passa sozinho para o próximo puzzle */
  autoNext: boolean;
}

const DEFAULTS: Prefs = { sound: true, soundStyle: 'wood', autoNext: false };

export function getPrefs(): Prefs {
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Prefs>) };
  } catch {
    return { ...DEFAULTS };
  }
}

export function setPref<K extends keyof Prefs>(key: K, value: Prefs[K]) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...getPrefs(), [key]: value }));
  } catch {
    /* armazenamento indisponível: a preferência vale só até fechar */
  }
}
