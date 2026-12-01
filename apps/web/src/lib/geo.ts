/** Polymarket Perps geographic policy, mirrored from its official API docs. */
const FULL_BLOCK_COUNTRIES = new Set([
  'AR', 'AU', 'BE', 'BY', 'BI', 'BR', 'CF', 'CD', 'CU', 'DE', 'ET', 'FR', 'GB', 'IE', 'IR', 'IQ',
  'IT', 'JP', 'KP', 'LB', 'LY', 'MM', 'MT', 'NI', 'NL', 'NZ', 'RU', 'SK', 'SI', 'SO', 'SS', 'SD',
  'SY', 'UM', 'US', 'VE', 'YE', 'ZW',
]);
const FULL_BLOCK_REGIONS = new Set(['CA-AB', 'CA-BC', 'CA-ON', 'CA-QC', 'UA-14', 'UA-43', 'UA-09']);
// Polymarket's currently published close-only country list.
const CLOSE_ONLY_COUNTRIES = new Set(['PL', 'SG', 'TH', 'TW']);
const CLOSE_ONLY_REGIONS = new Set<string>();
export const POLYMARKET_FULL_BLOCK_COUNTRIES = [...FULL_BLOCK_COUNTRIES];
export const POLYMARKET_CLOSE_ONLY_COUNTRIES = [...CLOSE_ONLY_COUNTRIES];

export type GeoAccess = 'allowed' | 'close_only' | 'blocked' | 'unknown';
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

/**
 * Classify a visitor using the current published Polymarket Perps policy.
 * Operator-configured entries can add restrictions but cannot remove the
 * upstream policy. Review the official list before each production release.
 */
export function geoAccess(countryValue: string | null | undefined, regionValue?: string | null): GeoAccess {
  const country = countryValue?.trim().toUpperCase() ?? '';
  if (!/^[A-Z]{2}$/.test(country)) return 'unknown';
  const region = regionValue?.trim().toUpperCase() ?? '';
  const subdivision = region ? `${country}-${region}` : '';
  if (FULL_BLOCK_COUNTRIES.has(country) || FULL_BLOCK_REGIONS.has(subdivision)
    || isBlocked(country, parseCountryList(process.env.GEO_BLOCKED_COUNTRIES))) return 'blocked';
  const closeOnlyRegions = new Set((process.env.GEO_CLOSE_ONLY_REGIONS ?? '').split(/[\s,]+/).map((v) => v.trim().toUpperCase()).filter(Boolean));
  if (CLOSE_ONLY_COUNTRIES.has(country) || CLOSE_ONLY_REGIONS.has(subdivision)
    || isBlocked(country, parseCountryList(process.env.GEO_CLOSE_ONLY_COUNTRIES)) || closeOnlyRegions.has(subdivision)) return 'close_only';
  return 'allowed';
}

/** Extra operator restrictions, kept separate from Polymarket's live policy. */
export function operatorGeoAccess(countryValue: string | null | undefined, regionValue?: string | null): GeoAccess {
  const country = countryValue?.trim().toUpperCase() ?? '';
  const blockedCountries = parseCountryList(process.env.GEO_BLOCKED_COUNTRIES);
  const closeOnlyCountries = parseCountryList(process.env.GEO_CLOSE_ONLY_COUNTRIES);
  const closeOnlyRegions = new Set((process.env.GEO_CLOSE_ONLY_REGIONS ?? '').split(/[\s,]+/).map((v) => v.trim().toUpperCase()).filter(Boolean));
  if (!/^[A-Z]{2}$/.test(country)) return blockedCountries.size || closeOnlyCountries.size || closeOnlyRegions.size ? 'unknown' : 'allowed';
  const subdivision = regionValue?.trim().toUpperCase() ? `${country}-${regionValue.trim().toUpperCase()}` : '';
  if (isBlocked(country, blockedCountries)) return 'blocked';
  if (isBlocked(country, closeOnlyCountries) || closeOnlyRegions.has(subdivision)) return 'close_only';
  if (closeOnlyRegions.size > 0 && !subdivision) return 'unknown';
  return 'allowed';
}

export function isFundingPath(pathname: string): boolean {
  return pathname === '/wallet' || pathname.startsWith('/wallet/') || pathname === '/onboarding'
    || pathname.startsWith('/onboarding/') || pathname === '/api/funding' || pathname.startsWith('/api/funding/');
}

export function isGeoOrderAllowed(input: {
  access: GeoAccess;
  polymarketBlocked?: boolean;
  country?: string | null;
  region?: string | null;
  reduceOnly: boolean;
}): boolean {
  const country = input.country?.toUpperCase() ?? '';
  const region = input.region?.toUpperCase() ?? '';
  // Do not combine two different geolocation providers with OR semantics:
  // that created false blocks when Vercel and Polymarket disagreed. A valid
  // live Polymarket response is the order gate. Its `blocked` flag also covers
  // fully blocked countries and regions, which must never be overridden by a
  // stale local policy snapshot.
  if (input.polymarketBlocked === false) return true;
  if (input.polymarketBlocked === true) {
    if (FULL_BLOCK_COUNTRIES.has(country) || FULL_BLOCK_REGIONS.has(`${country}-${region}`)) return false;
    const closeOnly = CLOSE_ONLY_COUNTRIES.has(country) || CLOSE_ONLY_REGIONS.has(`${country}-${region}`);
    return closeOnly && input.reduceOnly;
  }
  // If the provider is unreachable, retain the narrow emergency close-only
  // fallback. New exposure always requires a verified live provider response.
  return input.access === 'close_only' && input.reduceOnly;
}
