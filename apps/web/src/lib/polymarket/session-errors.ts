/** Plain-language messages for errors Polymarket returns when opening a trading session. */
export function sessionErrorMessage(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  if (/proxy_limit_reached/i.test(raw)) {
    return 'This wallet has too many trading sessions at Polymarket, and old ones could not be cleared automatically. Sign out the others from Settings → Privacy on a device where you are still signed in.';
  }
  if (/reject|denied|cancel/i.test(raw) && /sign|request|user/i.test(raw)) return 'You cancelled the signature in your wallet.';
  return raw || fallback;
}
