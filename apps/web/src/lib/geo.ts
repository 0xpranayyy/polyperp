/**
 * Jurisdiction blocking. The list of blocked countries is a legal decision,
 * so it lives in configuration (GEO_BLOCKED_COUNTRIES, ISO 3166-1 alpha-2,
 * comma separated) rather than in code. Empty means nothing is blocked.
 */
export const RESTRICTED_PATHS = ['/trade', '/wallet', '/portfolio', '/history', '/onboarding', '/algo', '/api/funding'];

export function parseCountryList(value: string | undefined): Set<string> {
  return new Set((value ?? '').split(/[\s,]+/).map((c) => c.trim().toUpperCase()).filter((c) => /^[A-Z]{2}$/.test(c)));
}

export function isRestrictedPath(pathname: string): boolean {
  return RESTRICTED_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export function isBlocked(country: string | null | undefined, blocked: Set<string>): boolean {
  return !!country && blocked.has(country.toUpperCase());
}
