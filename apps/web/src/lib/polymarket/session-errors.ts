/** Safe, plain-language messages for wallet and Polymarket session failures. */
export function sessionErrorMessage(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  if (/proxy_limit_reached/i.test(raw)) {
    return 'This wallet has too many trading sessions at Polymarket, and old ones could not be cleared automatically. Sign out the others from Settings → Privacy on a device where you are still signed in.';
  }
  if (/reject|denied|cancel/i.test(raw) && /sign|request|user/i.test(raw)) return 'You cancelled the signature in your wallet.';
  if (/chain.?id.*(same|match)|chain.?id.*current|wrong network|unsupported chain/i.test(raw)) {
    return 'Switch your wallet to Polygon, then retry the session check.';
  }
  // Provider and RPC errors can include implementation details or wallet data.
  // Never render those raw messages in a consumer-facing alert.
  return fallback;
}
