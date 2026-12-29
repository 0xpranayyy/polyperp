import { errorTextForMatching } from './error-text';

export type SessionErrorCategory = 'user_rejected' | 'wallet_request_pending' | 'wallet_disconnected' | 'wrong_network' | 'service_unavailable' | 'account_request_rejected' | 'session_limit' | 'unknown';

/** Categorize wallet/venue failures without exposing provider payloads to users. */
export function sessionErrorCategory(err: unknown): SessionErrorCategory {
  const raw = errorTextForMatching(err);
  if (/proxy_limit_reached|trading-session limit|trading session limit|session limit reached/i.test(raw)) return 'session_limit';
  if (/\b422\b|unprocessable entity/i.test(raw)) return 'account_request_rejected';
  if (/\b4001\b|user rejected|rejected the request|request was rejected|user denied|user cancelled|user canceled/i.test(raw)) return 'user_rejected';
  if (/\-32002|already pending|request pending|pending request|resource unavailable/i.test(raw)) return 'wallet_request_pending';
  if (/\b4900\b|\b4901\b|provider disconnected|wallet disconnected|disconnected from/i.test(raw)) return 'wallet_disconnected';
  if (/chain.?id.*(same|match)|chain.?id.*current|wrong network|unsupported chain/i.test(raw)) return 'wrong_network';
  if (/timeout|timed out|aborterror|network error|failed to fetch|\b429\b|\b50[0-9]\b|econnreset|etimedout/i.test(raw)) return 'service_unavailable';
  return 'unknown';
}

/** Safe, plain-language messages for wallet and Polymarket session failures. */
export function sessionErrorMessage(err: unknown, fallback: string): string {
  const category = sessionErrorCategory(err);
  if (category === 'session_limit') {
    return 'Polymarket says this account has reached its trading-session limit. Open Settings → Privacy → Recover, load the PerpsX-saved list, and choose one session to revoke. If no PerpsX sessions are listed, try registering without revoking first. If Polymarket still blocks registration, the old key is not in PerpsX’s registry; PerpsX will not revoke an unknown or other-app session automatically.';
  }
  if (category === 'user_rejected') return 'The wallet approval was cancelled. Reopen the approval prompt to try again.';
  if (category === 'wallet_request_pending') return 'A wallet request is already open. Finish or dismiss it in your wallet, then retry PerpsX.';
  if (category === 'wallet_disconnected') return 'Your wallet disconnected before the session check finished. Reconnect it, then retry.';
  if (category === 'wrong_network') return 'Switch your wallet to Polygon, then retry the session check.';
  if (category === 'account_request_rejected') {
    return 'Polymarket rejected the session creation request (HTTP 422). No session was confirmed. Retry once; if it repeats, share the response details with support.';
  }
  if (category === 'service_unavailable') {
    return 'The wallet or Polymarket session service did not respond in time. Check for an open wallet prompt, then retry when it is ready.';
  }
  // Provider and RPC errors can include implementation details or wallet data.
  // Never render those raw messages in a consumer-facing alert.
  return fallback;
}
