// Armazenamento persistente: impede que o navegador apague o progresso para liberar espaço.
// No Firefox para PC, pedir isso mostra um aviso de permissão; por isso é pedido uma única vez,
// num clique do usuário (fim do guia ou botão em Config.), e nunca automaticamente ao abrir.

const ASKED = 'aichess.persistAsked';

export async function isPersisted(): Promise<boolean> {
  return (await navigator.storage?.persisted?.()) ?? false;
}

export async function requestPersistence(): Promise<boolean> {
  localStorage.setItem(ASKED, '1');
  try {
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}

export const persistenceAsked = () => !!localStorage.getItem(ASKED);
