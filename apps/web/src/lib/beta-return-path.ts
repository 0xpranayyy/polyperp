import { DEFAULT_TRADE_HREF } from '@/lib/config';

const BETA_GATED_PATHS = ['/trade', '/wallet', '/portfolio', '/history', '/onboarding', '/algo', '/profile', '/orders', '/settings', '/rewards'];

/** Accept only an internal account route as a post-sign-in destination. */
export function safeBetaReturnPath(value: string | null | undefined): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return DEFAULT_TRADE_HREF;
  try {
    const url = new URL(value, 'https://perpsx.invalid');
    if (url.origin !== 'https://perpsx.invalid' || !BETA_GATED_PATHS.some((path) => url.pathname === path || url.pathname.startsWith(`${path}/`))) {
      return DEFAULT_TRADE_HREF;
    }
    return `${url.pathname}${url.search}`;
  } catch {
    return DEFAULT_TRADE_HREF;
  }
}

export function betaReturnPathFromLocation(): string {
  if (typeof window === 'undefined') return DEFAULT_TRADE_HREF;
  return safeBetaReturnPath(new URLSearchParams(window.location.search).get('next'));
}
