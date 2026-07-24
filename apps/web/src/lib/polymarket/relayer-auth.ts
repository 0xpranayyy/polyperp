'use client';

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
