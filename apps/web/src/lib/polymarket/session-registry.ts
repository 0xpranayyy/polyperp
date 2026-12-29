'use client';

export type RegisteredTradingSession = {
  accountWallet: string;
  proxy: string;
  expiresAt: number;
  revokedAt: number | null;
};

async function checkedJson(response: Response) {
  const body = await response.json().catch(() => ({})) as { error?: unknown };
  if (!response.ok) throw new Error(typeof body.error === 'string' ? body.error : 'session_registry_unavailable');
  return body;
}

export async function listRegisteredTradingSessions(accountWallet?: string): Promise<RegisteredTradingSession[]> {
  const query = accountWallet ? `?${new URLSearchParams({ accountWallet })}` : '';
  const response = await fetch(`/api/beta/trading-sessions${query}`, {
    credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(8_000),
  });
  const body = await checkedJson(response) as { sessions?: unknown };
  if (!Array.isArray(body.sessions)) throw new Error('session_registry_invalid_response');
  return body.sessions as RegisteredTradingSession[];
}

export async function recordTradingSession(input: {
  accountWallet: string;
  proxy: string;
  expiresAt: number;
  action?: 'register' | 'revoked';
}): Promise<void> {
  const response = await fetch('/api/beta/trading-sessions', {
    method: 'POST', credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(8_000),
    body: JSON.stringify({ ...input, action: input.action ?? 'register', label: 'polyperp-web' }),
  });
  await checkedJson(response);
}
