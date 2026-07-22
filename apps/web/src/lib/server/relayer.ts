import 'server-only';

/**
 * Relayer credentials for gasless Polymarket txs.
 * Server-only — never import from client components or expose via NEXT_PUBLIC_*.
 * Create keys at polymarket.com → Settings → API Keys.
 */
export function getRelayerCredentials(): { key: string; address: string } | null {
  const key = process.env.POLYMARKET_RELAYER_KEY?.trim();
  const address = process.env.POLYMARKET_RELAYER_ADDRESS?.trim();
  if (!key || !address) return null;
  return { key, address };
}

export function isGaslessConfigured(): boolean {
  return getRelayerCredentials() !== null;
}
