'use client';

import type { PerpsCredentials } from '@polymarket/client';

const STORAGE_KEY = 'polyperp:perps-credentials';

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
