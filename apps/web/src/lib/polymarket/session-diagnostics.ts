'use client';

type DiagnosticValue = string | number | boolean | null | undefined;
type DiagnosticFields = Record<string, DiagnosticValue>;

const STORAGE_KEY = 'perpsx:session-diagnostics:events';
const MAX_EVENTS = 40;

export function isSessionDiagnosticsEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return new URLSearchParams(window.location.search).get('sessionDiagnostics') === '1'
      || window.localStorage.getItem('perpsx:session-diagnostics') === '1';
  } catch {
    return false;
  }
}

export function maskWallet(address: string | null | undefined): string | null {
  if (!address) return null;
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

/** Hash the venue's proxy/session identifier before it reaches diagnostics. */
export async function sessionIdFingerprint(sessionId: string | null | undefined): Promise<string | null> {
  if (!sessionId || !globalThis.crypto?.subtle) return null;
  try {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(sessionId));
    return Array.from(new Uint8Array(digest).slice(0, 8), (byte) => byte.toString(16).padStart(2, '0')).join('');
  } catch {
    return null;
  }
}

/**
 * Opt-in, local-only diagnostics for session restore. Never pass credentials,
 * signatures, access tokens or request bodies to this function. A compact copy
 * in sessionStorage lets an operator compare the immediately preceding page
 * load with the current refresh without sending wallet data to a server.
 */
export function logSessionDiagnostic(event: string, fields: DiagnosticFields = {}) {
  if (!isSessionDiagnosticsEnabled()) return;
  const record = { at: new Date().toISOString(), event, ...fields };
  try {
    const existing = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? '[]') as unknown;
    const events = Array.isArray(existing) ? existing : [];
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify([...events, record].slice(-MAX_EVENTS)));
  } catch { /* diagnostics must never affect session restoration */ }
  console.info('[perps-session:diagnostic]', record);
}
