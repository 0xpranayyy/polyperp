const EVENT_NAME = 'perpsx:wallet-auth-prompt';

/** Open the PerpsX sign-in guide before the wallet provider prompt. */
export function requestWalletAuthPrompt() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(EVENT_NAME));
  }
}

export function subscribeWalletAuthPrompt(onOpen: () => void) {
  if (typeof window === 'undefined') return () => undefined;
  window.addEventListener(EVENT_NAME, onOpen);
  return () => window.removeEventListener(EVENT_NAME, onOpen);
}
