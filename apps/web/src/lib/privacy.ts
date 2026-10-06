'use client';

export const SENTRY_CONSENT_KEY = 'perpsx:sentry-consent';
const LOCAL_KEYS = [
  'perpsx:settings', 'perpsx:audit-log', 'perpsx:accounts',
  'polyperp:perps-credentials', 'polyperp', 'perpsx:sentry-consent', 'perpsx:storage-notice-dismissed',
];

export function getSentryConsent(): boolean {
  if (typeof window === 'undefined') return false;
  try { return localStorage.getItem(SENTRY_CONSENT_KEY) === 'accepted'; } catch { return false; }
}

export function setSentryConsent(accepted: boolean): void {
  try { localStorage.setItem(SENTRY_CONSENT_KEY, accepted ? 'accepted' : 'declined'); } catch { /* storage may be unavailable */ }
  window.dispatchEvent(new CustomEvent('perpsx:privacy-consent', { detail: { accepted } }));
}

export function clearPerpsxBrowserData(): void {
  window.dispatchEvent(new CustomEvent('perpsx:privacy-consent', { detail: { accepted: false } }));
  try { LOCAL_KEYS.forEach((key) => localStorage.removeItem(key)); } catch { /* storage may be unavailable */ }
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const key = sessionStorage.key(i);
      if (key?.startsWith('perpsx:cloid:')) sessionStorage.removeItem(key);
    }
  } catch { /* storage may be unavailable */ }
}
