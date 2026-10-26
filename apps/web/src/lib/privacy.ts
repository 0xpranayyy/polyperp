'use client';

export const SENTRY_CONSENT_KEY = 'perpsx:sentry-consent';
const LOCAL_KEYS = [
  'perpsx:settings', 'perpsx:audit-log', 'perpsx:accounts',
  'polyperp:perps-credentials', 'polyperp:perps-account', 'polyperp', 'perpsx:sentry-consent', 'perpsx:storage-notice-dismissed',
  'perpsx:watchlist', 'perpsx:price-alerts:v1', 'perpsx:funding-ops:v1', 'px_chart_indicators', 'px_twap_jobs', 'px_sync_meta',
  'px_journal', 'px_share_hide_amounts',
];

export function getSentryConsent(): boolean {
  if (typeof window === 'undefined') return false;
  try { return localStorage.getItem(SENTRY_CONSENT_KEY) === 'accepted'; } catch { return false; }
}

export function setSentryConsent(accepted: boolean): void {
  try { localStorage.setItem(SENTRY_CONSENT_KEY, accepted ? 'accepted' : 'declined'); } catch { /* storage may be unavailable */ }
  window.dispatchEvent(new CustomEvent('perpsx:privacy-consent', { detail: { accepted } }));
}

/**
 * Clears PerpsX data from this browser.
 *
 * Revokes the Polymarket trading credentials first. Removing the local copy
 * alone left the delegated session valid at the exchange until it expired, so a
 * user clearing their data on a shared machine kept trading authority alive
 * without knowing it. Resolves to whether revocation reached Polymarket, so the
 * caller can say so rather than implying more than happened.
 */
export async function clearPerpsxBrowserData(): Promise<{ revoked: boolean }> {
  let revoked = false;
  try {
    const { revokePolymarketSession, closePolymarketSession } = await import('@/lib/polymarket/session');
    revoked = await revokePolymarketSession();
    await closePolymarketSession();
  } catch {
    // Revocation is best-effort; local data is still cleared below.
  }

  window.dispatchEvent(new CustomEvent('perpsx:privacy-consent', { detail: { accepted: false } }));
  try { LOCAL_KEYS.forEach((key) => localStorage.removeItem(key)); } catch { /* storage may be unavailable */ }
  // Delegated Perps credentials and their non-extractable encryption key live
  // in IndexedDB, separate from ordinary preferences in localStorage.
  try {
    const { clearStoredCredentials } = await import('@/lib/polymarket/credentials');
    await clearStoredCredentials();
  } catch { /* local data is still cleared; report `revoked` separately */ }
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key?.startsWith('px_rw_') || key?.startsWith('px_chart_drawings:') || key?.startsWith('px_builder_fee_dismissed:')) localStorage.removeItem(key);
    }
  } catch { /* storage may be unavailable */ }
  // Sign this browser out of Rewards (HttpOnly cookie). Points stay on the server until the user leaves Rewards.
  try {
    await fetch('/api/rewards/session', { method: 'DELETE', credentials: 'same-origin' });
  } catch { /* rewards may be disabled */ }
  // The same session cookie backs cross-device sync; the server copy stays until deleted in Settings.
  try {
    await fetch('/api/sync/session', { method: 'DELETE', credentials: 'same-origin' });
  } catch { /* sync may be disabled */ }
  try {
    await fetch('/api/kol/attribution', { method: 'DELETE', credentials: 'same-origin' });
  } catch { /* attribution may be disabled */ }
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const key = sessionStorage.key(i);
      if (key?.startsWith('perpsx:cloid:')) sessionStorage.removeItem(key);
    }
  } catch { /* storage may be unavailable */ }

  return { revoked };
}
