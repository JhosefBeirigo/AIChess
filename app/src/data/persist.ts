// Armazenamento persistente: impede que o navegador apague o progresso para liberar espaço.
// No Firefox para PC, pedir isso mostra um aviso de permissão; por isso é pedido uma única vez,
// num clique do usuário (fim do guia ou botão em Config.), e nunca automaticamente ao abrir.

export async function isPersisted(): Promise<boolean> {
  return (await navigator.storage?.persisted?.()) ?? false;
}

export async function requestPersistence(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}

/** navigator.storage só existe com HTTPS (ou localhost); pelo IP da rede local não há como pedir. */
export const persistenceAvailable = () => !!navigator.storage?.persist;
