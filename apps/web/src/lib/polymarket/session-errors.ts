/** Plain-language messages for errors Polymarket returns when opening a trading session. */
export function sessionErrorMessage(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  if (/proxy_limit_reached/i.test(raw)) {
    return 'This wallet has too many active trading sessions at Polymarket. On a browser or device where PerpsX still works for you, open Settings → Privacy → Trading sessions and sign out the others. Otherwise, try again after an older session expires: PerpsX sessions now last 24 hours (sessions from earlier versions last up to 7 days).';
  }
  if (/reject|denied|cancel/i.test(raw) && /sign|request|user/i.test(raw)) return 'You cancelled the signature in your wallet.';
  return raw || fallback;
}
