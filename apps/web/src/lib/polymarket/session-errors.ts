import { errorTextForMatching } from './error-text';

/** Safe, plain-language messages for wallet and Polymarket session failures. */
export function sessionErrorMessage(err: unknown, fallback: string): string {
  const raw = errorTextForMatching(err);
  if (/proxy_limit_reached/i.test(raw)) {
    return 'Polymarket reports that this account has reached its trading-session limit. PerpsX did not revoke any session. On a device with a working PerpsX session, open Settings → Privacy, review the PerpsX sessions, and sign out only a device you no longer use. Then retry here. Polymarket and other app sessions are left alone.';
  }
  if (/reject|denied|cancel/i.test(raw) && /sign|request|user/i.test(raw)) return 'You cancelled the signature in your wallet.';
  if (/chain.?id.*(same|match)|chain.?id.*current|wrong network|unsupported chain/i.test(raw)) {
    return 'Switch your wallet to Polygon, then retry the session check.';
  }
  // Provider and RPC errors can include implementation details or wallet data.
  // Never render those raw messages in a consumer-facing alert.
  return fallback;
}
