/** Polymarket Perps credentials held by a wallet, identified without secrets. */
import { AGENT_SESSION_LABEL } from './agent-token';

export { AGENT_SESSION_LABEL };

export const SESSION_LABEL = 'polyperp-web';

export type TradingSessionKey = {
  proxy: string;
  label: string | null;
  expiresAt: number;
  expired: boolean;
  /** The key this browser is trading with. */
  current: boolean;
  /** Created by PerpsX (on any browser or device), not another app. */
  perpsx: boolean;
  /** Handed to an agent from /agent, not held by a browser. */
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

/** Only PerpsX browser sessions can be bulk-revoked from PerpsX settings. */
export function otherPerpsxSessions(keys: TradingSessionKey[]): TradingSessionKey[] {
  return keys.filter((key) => key.perpsx && !key.current);
}
