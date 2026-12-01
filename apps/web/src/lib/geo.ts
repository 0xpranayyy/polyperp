/** Established PerpsX Perps classifications. New orders also require live venue eligibility. */
const FULL_BLOCK_COUNTRIES = new Set(['CU', 'IR', 'KP', 'SY']);
const FULL_BLOCK_REGIONS = new Set(['UA-14', 'UA-43', 'UA-09']);
const CLOSE_ONLY_COUNTRIES = new Set([
  'AR', 'AU', 'BE', 'BY', 'BI', 'BR', 'CF', 'CD', 'ET', 'FR', 'DE', 'IQ', 'IT', 'LB', 'LY', 'MM',
  'NZ', 'NI', 'PL', 'RU', 'SG', 'SO', 'SK', 'SI', 'SS', 'SD', 'TW', 'TH', 'GB', 'US', 'UM', 'VE',
  'YE', 'ZW', 'IE', 'JP', 'NL', 'KR',
]);
const CLOSE_ONLY_REGIONS = new Set(['CA-BC', 'CA-ON', 'CA-AB', 'CA-QC']);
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
 * Classify a visitor using PerpsX's established Perps interface policy.
 * Operator-configured entries can add restrictions; order submission separately
 * checks Polymarket's live geoblock decision.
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
  // A valid Polymarket response is authoritative for opening orders. Keep the
  // established PerpsX close-only map for reducing existing positions; the
  // broader general Polymarket country list must not hide those controls.
  if (input.polymarketBlocked === false) return true;
  if (input.polymarketBlocked === true) {
    if (FULL_BLOCK_COUNTRIES.has(country) || FULL_BLOCK_REGIONS.has(`${country}-${region}`)) return false;
    const closeOnly = input.access === 'close_only' || CLOSE_ONLY_COUNTRIES.has(country) || CLOSE_ONLY_REGIONS.has(`${country}-${region}`);
    return closeOnly && input.reduceOnly;
  }
  // If the provider is unreachable, retain the narrow emergency close-only
  // fallback. New exposure always requires a verified live provider response.
  return input.access === 'close_only' && input.reduceOnly;
}
