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

type Stored = { wallet: string; credentials: PerpsCredentials };
type StoredEntry = { signer: string; accountWallet: string; credentials: PerpsCredentials };
type StoredV2 = { version: 2; entries: StoredEntry[] };

function readStored(): StoredV2 | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Stored | StoredV2;
    if ('version' in parsed && parsed.version === 2 && Array.isArray(parsed.entries)) return parsed;
    // Older PerpsX versions stored one credential tagged with one wallet. Keep
    // it readable until a successful resume binds it to signer + account.
    if ('wallet' in parsed && typeof parsed.wallet === 'string' && parsed.credentials) {
      return { version: 2, entries: [{ signer: parsed.wallet.toLowerCase(), accountWallet: parsed.wallet.toLowerCase(), credentials: parsed.credentials }] };
    }
    return null;
  } catch {
    return null;
  }
}

function writeStored(value: StoredV2) {
  if (typeof window === 'undefined') return;
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(value)); } catch { /* browser storage may be disabled */ }
}

/** Credentials are scoped to both the signing wallet and its Polymarket account. */
export function loadSessionCredentials(signer: string, accountWallet: string): PerpsCredentials | null {
  const entry = readStored()?.entries.find((item) =>
    item.signer.toLowerCase() === signer.toLowerCase()
    && item.accountWallet.toLowerCase() === accountWallet.toLowerCase());
  if (entry) return entry.credentials;

  // Compatibility for a single legacy record whose wallet field was either
  // the signer or account. The pair is already selected by the signer mapping.
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Stored;
    if (parsed.wallet?.toLowerCase() === signer.toLowerCase() || parsed.wallet?.toLowerCase() === accountWallet.toLowerCase()) {
      return parsed.credentials ?? null;
    }
  } catch { /* malformed storage is ignored */ }
  return null;
}

export function saveSessionCredentials(signer: string, accountWallet: string, credentials: PerpsCredentials) {
  const entries = readStored()?.entries ?? [];
  const keyMatches = (entry: StoredEntry) => entry.signer.toLowerCase() === signer.toLowerCase()
    && entry.accountWallet.toLowerCase() === accountWallet.toLowerCase();
  const next = entries.filter((entry) => !keyMatches(entry));
  next.unshift({ signer: signer.toLowerCase(), accountWallet: accountWallet.toLowerCase(), credentials });
  // Bound browser storage while retaining the current and recently used accounts.
  writeStored({ version: 2, entries: next.slice(0, 10) });
}

export function clearSessionCredentials(signer: string, accountWallet?: string) {
  const entries = readStored()?.entries ?? [];
  writeStored({
    version: 2,
    entries: entries.filter((entry) => entry.signer.toLowerCase() !== signer.toLowerCase()
      || (accountWallet && entry.accountWallet.toLowerCase() !== accountWallet.toLowerCase())),
  });
}

export function loadStoredCredentials(wallet: string): PerpsCredentials | null {
  const entry = readStored()?.entries.find((item) => item.accountWallet.toLowerCase() === wallet.toLowerCase()
    || item.signer.toLowerCase() === wallet.toLowerCase());
  const credentials = entry?.credentials ?? loadLegacyCredential(wallet);
  return credentials && credentials.expiresAt > Date.now() ? credentials : null;
}

export function saveStoredCredentials(wallet: string, credentials: PerpsCredentials) {
  saveSessionCredentials(wallet, wallet, credentials);
}

export function clearStoredCredentials() {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(STORAGE_KEY);
}

function loadLegacyCredential(wallet: string): PerpsCredentials | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Stored;
    return parsed.wallet?.toLowerCase() === wallet.toLowerCase() ? parsed.credentials : null;
  } catch { return null; }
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
