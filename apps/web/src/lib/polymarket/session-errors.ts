/** Plain-language messages for errors Polymarket returns when opening a trading session. */
export function sessionErrorMessage(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  if (/proxy_limit_reached/i.test(raw)) {
    return 'This wallet has too many open trading sessions at Polymarket. Sign out the others from Settings → Privacy on a device where you are still signed in, or try again later: old sessions expire on their own.';
  }
  if (/reject|denied|cancel/i.test(raw) && /sign|request|user/i.test(raw)) return 'You cancelled the signature in your wallet.';
  return raw || fallback;
}
