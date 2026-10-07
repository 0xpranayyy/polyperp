'use client';

import type { PerpsCredentials } from '@polymarket/client';

const STORAGE_KEY = 'polyperp:perps-credentials';
/**
 * Which account wallet a signer last opened a session against.
 *
 * Without this, every open retried the Deposit Wallet first. For a signer whose
 * Deposit Wallet is not deployed there are no stored credentials under it, so
 * the attempt asked the wallet for a fresh signature, failed, and only then
 * fell back — making the user re-sign on every refresh.
 */
const ACCOUNT_KEY = 'polyperp:perps-account';

type Stored = {
  wallet: string;
  credentials: PerpsCredentials;
};

export function loadStoredCredentials(wallet: string): PerpsCredentials | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Stored;
    if (parsed.wallet.toLowerCase() !== wallet.toLowerCase()) return null;
    if (parsed.credentials.expiresAt <= Date.now()) return null;
    return parsed.credentials;
  } catch {
    return null;
  }
}

export function saveStoredCredentials(wallet: string, credentials: PerpsCredentials) {
  if (typeof window === 'undefined') return;
  const payload: Stored = { wallet: wallet.toLowerCase(), credentials };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
}

export function clearStoredCredentials() {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(STORAGE_KEY);
}

/** Remember the account wallet that worked for this signer. */
export function saveResolvedAccount(signer: string, accountWallet: string) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(ACCOUNT_KEY, JSON.stringify({
      signer: signer.toLowerCase(),
      wallet: accountWallet,
    }));
  } catch { /* preference only */ }
}

/** The account wallet this signer last traded as, if any. */
export function loadResolvedAccount(signer: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(ACCOUNT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { signer: string; wallet: string };
    if (parsed.signer?.toLowerCase() !== signer.toLowerCase()) return null;
    return parsed.wallet ?? null;
  } catch {
    return null;
  }
}

export function clearResolvedAccount() {
  if (typeof window === 'undefined') return;
  try { localStorage.removeItem(ACCOUNT_KEY); } catch { /* preference only */ }
}
