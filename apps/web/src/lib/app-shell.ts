/** Public marketing pages — slim nav only when logged out. */
export function isMarketingRoute(pathname: string): boolean {
  return pathname === '/' || pathname === '/learn' || pathname.startsWith('/legal') || pathname.startsWith('/docs') || pathname === '/status' || pathname === '/whitepaper';
}

export function isAuthRoute(pathname: string): boolean {
  return pathname.startsWith('/auth') || pathname.startsWith('/onboarding');
}

/** Standalone invite gate: no trading navigation or fixed mobile bar around the access flow. */
export function isChromeHiddenRoute(pathname: string): boolean {
  return isAuthRoute(pathname) || pathname === '/invite';
}

/** Trading / account surfaces — always use app chrome (guests can browse). */
export function isAppRoute(pathname: string): boolean {
  if (isChromeHiddenRoute(pathname) || isMarketingRoute(pathname)) return false;
  return true;
}

export type NavMode = 'hidden' | 'marketing' | 'app';

export function resolveNavMode(
  pathname: string,
  { hasSession, privyConnected, sessionSyncing }: { hasSession: boolean; privyConnected: boolean; sessionSyncing: boolean },
): NavMode {
  if (isChromeHiddenRoute(pathname)) return 'hidden';
  if (hasSession || privyConnected || sessionSyncing) return 'app';
  if (isMarketingRoute(pathname)) return 'marketing';
  return 'app';
}
