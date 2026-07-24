import 'server-only';

/**
 * Gasless is disabled: the only client we had for it (remoteRelayerAuth,
 * removed from relayer-auth.ts) required exposing the relayer secret to the
 * browser via an API route — it was returning the raw key to any
 * unauthenticated caller. There is no safe way to hand a relayer credential
 * to the browser; Polymarket's own docs say never to put a Relayer API Key
 * in client-side code. Keep returning false until a proper server-side
 * transaction relay exists.
 */
export function isGaslessConfigured(): boolean {
  return false;
}
