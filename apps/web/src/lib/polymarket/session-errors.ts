/** Plain-language messages for errors Polymarket returns when opening a trading session. */
export function sessionErrorMessage(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  if (/proxy_limit_reached/i.test(raw)) {
    return 'This wallet has too many active trading sessions at Polymarket. Sign out of PerpsX on other browsers or devices, or wait for older sessions to expire (they last 7 days), then try again.';
  }
  if (/reject|denied|cancel/i.test(raw) && /sign|request|user/i.test(raw)) return 'You cancelled the signature in your wallet.';
  return raw || fallback;
}
