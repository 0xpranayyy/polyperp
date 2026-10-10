'use client';

/** Browser side of email notifications (/api/email). */
export interface EmailPrefs { priceAlerts: boolean; liquidation: boolean; product: boolean }
export interface EmailStatus {
  enabled: boolean;
  signedIn?: boolean;
  address?: string;
  email?: string | null;
  verified?: boolean;
  prefs?: EmailPrefs;
  resendAt?: number | null;
}

const ERRORS: Record<string, string> = {
  invalid_email: 'Enter a valid email address.',
  too_many_requests: 'Too many attempts. Try again in an hour.',
  wait_before_resending: 'Wait a minute before asking for another link.',
  email_send_failed: 'The confirmation email could not be sent. Try again shortly.',
  sign_in_required: 'Sign in with your wallet first.',
};

async function call<T>(method: string, body?: unknown): Promise<T> {
  const res = await fetch('/api/email', { method, credentials: 'same-origin', cache: 'no-store', headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(ERRORS[data.error] ?? 'Something went wrong. Try again.');
  return data as T;
}

export const emailApi = {
  status: () => call<EmailStatus>('GET'),
  subscribe: (email: string, prefs: EmailPrefs) => call<{ ok: true; verified: boolean }>('POST', { email, prefs }),
  updatePrefs: (prefs: Partial<EmailPrefs>) => call<{ ok: true; prefs: EmailPrefs }>('PATCH', prefs),
  remove: () => call<{ ok: true }>('DELETE'),
};

/** Ask the server to email a liquidation warning (it decides whether and how often). */
export function reportLiquidationRisk(p: { marketId: string; symbol: string; side: 'long' | 'short'; size: number; leverage: number; markPrice: number; liquidationPrice: number; margin: number }): void {
  void fetch('/api/email/notify', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(p) }).catch(() => undefined);
}
