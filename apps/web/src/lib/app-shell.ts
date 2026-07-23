/** Routes that use the public marketing chrome (no app nav). */
export function isMarketingRoute(pathname: string): boolean {
  return pathname === '/' || pathname.startsWith('/legal');
}

export function isAuthRoute(pathname: string): boolean {
  return pathname.startsWith('/auth') || pathname.startsWith('/onboarding');
}

export type NavMode = 'hidden' | 'marketing' | 'app';

export function resolveNavMode(pathname: string, isAuthenticated: boolean): NavMode {
  if (isAuthRoute(pathname)) return 'hidden';
  if (isAuthenticated) return 'app';
  return 'marketing';
}
