/**
 * Trading keys ("proxies") a wallet holds at Polymarket Perps.
 *
 * Polymarket allows PROXY_LIMIT labelled proxies per account, and an expired
 * proxy keeps its slot until it is deleted. Unlabelled proxies do not count,
 * but each new one replaces the previous unlabelled one, so PerpsX labels its
 * sessions (one per browser) and uses an unlabelled proxy only to recover when
 * every slot is taken.
 *
 * Keys handed to an agent carry their own label (AGENT_SESSION_LABEL) so they
 * can be told apart and revoked on their own. They must stay labelled: an
 * unlabelled key would be silently replaced by the next unlabelled one,
 * including the recovery key `freeSessionSlots` opens.
 */
import { AGENT_SESSION_LABEL } from './agent-token';
import { errorTextForMatching } from './error-text';

export { AGENT_SESSION_LABEL };

export const SESSION_LABEL = 'polyperp-web';
export const PROXY_LIMIT = 10;

export type TradingSessionKey = {
  proxy: string;
  label: string | null;
  expiresAt: number;
  expired: boolean;
  /** The key this browser is trading with. */
  current: boolean;
  /** Created by PerpsX (on any browser or device), not by polymarket.com or another app. */
  perpsx: boolean;
  /**
   * Handed to an agent (an MCP server on the user's machine) from /agent, not
   * held by a browser. Deliberately not `perpsx`: `slotsToFree` sacrifices only
   * `perpsx` keys, so a live agent key is never deleted to free a slot for a
   * browser session. An expired one is still reclaimed by `expiredLabelled`.
   */
  agent: boolean;
};

export type SavedSessionKeyState = 'valid' | 'invalid' | 'unavailable';

/** Only a confirmed authorization failure proves a saved credential is invalid. */
export function savedSessionRequestFailure(status: number | null): SavedSessionKeyState {
  return status === 401 || status === 403 ? 'invalid' : 'unavailable';
}

export function savedSessionKeyState(
  keys: TradingSessionKey[],
  proxy: string,
): Exclude<SavedSessionKeyState, 'unavailable'> {
  const current = keys.find((key) => key.proxy.toLowerCase() === proxy.toLowerCase());
  return current && !current.expired ? 'valid' : 'invalid';
}

export function toSessionKeys(
  raw: { proxy: unknown; label?: string | null; expiresAt: number }[],
  currentProxy: string,
  now: number,
): TradingSessionKey[] {
  return raw
    .map((k) => ({
      proxy: String(k.proxy),
      label: k.label ?? null,
      expiresAt: k.expiresAt,
      expired: k.expiresAt <= now,
      current: String(k.proxy).toLowerCase() === currentProxy.toLowerCase(),
      perpsx: k.label === SESSION_LABEL,
      agent: k.label === AGENT_SESSION_LABEL,
    }))
    .sort((a, b) => Number(b.current) - Number(a.current) || Number(a.expired) - Number(b.expired) || b.expiresAt - a.expiresAt);
}

/**
 * Expired labelled keys. They can no longer sign anything, but still hold a
 * slot, so deleting them is always safe, whichever app created them.
 */
export function expiredLabelled(keys: TradingSessionKey[]): TradingSessionKey[] {
  return keys.filter((k) => k.expired && k.label != null && !k.current);
}

/**
 * Keys to delete so one new labelled session fits. Expired ones first; if
 * none have expired, the PerpsX key closest to expiry (another PerpsX browser
 * is signed out). Live keys from polymarket.com or other apps are never
 * touched. Empty when nothing can be freed.
 */
export function slotsToFree(keys: TradingSessionKey[]): TradingSessionKey[] {
  const expired = expiredLabelled(keys);
  if (expired.length) return expired;
  const labelled = keys.filter((k) => k.label != null).length;
  if (labelled < PROXY_LIMIT) return [];
  const oldest = keys
    .filter((k) => k.perpsx && !k.current)
    .sort((a, b) => a.expiresAt - b.expiresAt)[0];
  return oldest ? [oldest] : [];
}

export const isProxyLimitError = (err: unknown): boolean =>
  /proxy_limit_reached/i.test(errorTextForMatching(err));
