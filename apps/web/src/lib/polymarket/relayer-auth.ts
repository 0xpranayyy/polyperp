'use client';

import type { ApiKeyAuthorization } from '@polymarket/client';

let gaslessCached: boolean | null = null;

/** Whether gasless deposits/approvals are configured on the server. */
export async function isGaslessEnabled(): Promise<boolean> {
  if (gaslessCached != null) return gaslessCached;
  try {
    const res = await fetch('/api/relayer/status', { cache: 'no-store' });
    if (!res.ok) {
      gaslessCached = false;
      return false;
    }
    const data = (await res.json()) as { gaslessEnabled?: boolean };
    gaslessCached = !!data.gaslessEnabled;
    return gaslessCached;
  } catch {
    gaslessCached = false;
    return false;
  }
}

/** Relayer auth via server — keys never embedded in the client bundle. */
export function remoteRelayerAuth(): ApiKeyAuthorization {
  return {
    isBuilderKey: false,
    supportGasless: true,
    async authorize() {
      const res = await fetch('/api/relayer/authorize', { cache: 'no-store' });
      if (!res.ok) {
        throw new Error('Gasless relayer is not configured — deposit with MATIC for gas or contact support');
      }
      return res.json() as Promise<Record<string, string>>;
    },
  };
}
