export type BetaAccessPayload = {
  error?: string;
  entitled?: boolean;
  recoveryOnly?: boolean;
  inviteRequired?: boolean;
  revoked?: boolean;
  referral?: { allowance: number; used: number; remaining: number; code: string | null };
};

type Fetcher = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

/**
 * Read the beta profile and repair a missing app session when the user is
 * still authenticated with Privy. The server remains authoritative for both
 * identity and entitlement; this client helper never grants access itself.
 */
export async function loadBetaAccess(
  fetcher: Fetcher,
  getAccessToken: () => Promise<string | null>,
  signal?: AbortSignal,
): Promise<BetaAccessPayload> {
  let response = await fetcher('/api/beta/me', {
    credentials: 'same-origin',
    cache: 'no-store',
    ...(signal ? { signal } : {}),
  });

  if (response.status === 401) {
    const accessToken = await getAccessToken();
    if (!accessToken) throw new Error('beta_unavailable');
    response = await fetcher('/api/beta/session', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { authorization: `Bearer ${accessToken}` },
      ...(signal ? { signal } : {}),
    });
  }

  const data = await response.json().catch(() => ({})) as BetaAccessPayload;
  if (!response.ok) throw new Error(data.error ?? 'beta_unavailable');
  return data;
}
