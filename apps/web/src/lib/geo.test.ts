import { describe, expect, it } from 'vitest';
import { geoAccess, isBlocked, isFundingPath, isGeoOrderAllowed, isRestrictedPath, parseCountryList } from './geo';

describe('geo blocking', () => {
  it('parses an ISO country list and ignores junk', () => {
    expect([...parseCountryList(' us, gb ,X, 12,fr')]).toEqual(['US', 'GB', 'FR']);
    expect(parseCountryList(undefined).size).toBe(0);
  });

  it('restricts trading and funding paths only', () => {
    expect(isRestrictedPath('/trade/6')).toBe(true);
    expect(isRestrictedPath('/api/funding/sign')).toBe(true);
    expect(isRestrictedPath('/markets/btc')).toBe(false);
    expect(isRestrictedPath('/tradex')).toBe(false);
    expect(isRestrictedPath('/legal/terms')).toBe(false);
  });

  it('blocks only listed countries and never an unknown one', () => {
    const list = parseCountryList('US');
    expect(isBlocked('us', list)).toBe(true);
    expect(isBlocked('IN', list)).toBe(false);
    expect(isBlocked(null, list)).toBe(false);
  });

  it('preserves established PerpsX close-only access classifications', () => {
    expect(geoAccess('US')).toBe('close_only');
    expect(geoAccess('GB')).toBe('close_only');
    expect(geoAccess('IN')).toBe('allowed');
    expect(geoAccess('IR')).toBe('blocked');
    expect(geoAccess('SG')).toBe('close_only');
    expect(geoAccess('FR')).toBe('close_only');
  });

  it('applies subnational restrictions and fails closed for unknown locations', () => {
    expect(geoAccess('CA', 'ON')).toBe('close_only');
    expect(geoAccess('UA', '14')).toBe('blocked');
    expect(geoAccess(null)).toBe('unknown');
    expect(isFundingPath('/api/funding/withdraw')).toBe(true);
    expect(isFundingPath('/trade/btc')).toBe(false);
  });

  it('allows only exposure-reducing orders in close-only regions, including when Polymarket is unreachable', () => {
    expect(isGeoOrderAllowed({ access: 'close_only', polymarketBlocked: true, country: 'US', reduceOnly: true })).toBe(true);
    expect(isGeoOrderAllowed({ access: 'close_only', polymarketBlocked: true, country: 'US', reduceOnly: false })).toBe(false);
    expect(isGeoOrderAllowed({ access: 'close_only', polymarketBlocked: true, country: 'FR', reduceOnly: true })).toBe(true);
    expect(isGeoOrderAllowed({ access: 'close_only', polymarketBlocked: true, country: 'FR', reduceOnly: false })).toBe(false);
    expect(isGeoOrderAllowed({ access: 'close_only', reduceOnly: true })).toBe(true);
    expect(isGeoOrderAllowed({ access: 'close_only', reduceOnly: false })).toBe(false);
    expect(isGeoOrderAllowed({ access: 'allowed', polymarketBlocked: true, country: 'IN', reduceOnly: true })).toBe(false);
    expect(isGeoOrderAllowed({ access: 'allowed', polymarketBlocked: true, country: 'US', reduceOnly: true })).toBe(true);
    expect(isGeoOrderAllowed({ access: 'allowed', polymarketBlocked: false, country: 'IN', reduceOnly: false })).toBe(true);
    expect(isGeoOrderAllowed({ access: 'blocked', polymarketBlocked: false, country: 'US', reduceOnly: false })).toBe(true);
  });

  it('lets operator configuration add restrictions without overriding upstream policy', () => {
    process.env.GEO_BLOCKED_COUNTRIES = 'IN';
    process.env.GEO_CLOSE_ONLY_COUNTRIES = 'BR';
    process.env.GEO_CLOSE_ONLY_REGIONS = 'CA-ON';
    expect(geoAccess('IN')).toBe('blocked');
    expect(geoAccess('BR')).toBe('close_only');
    expect(geoAccess('US')).toBe('close_only');
    delete process.env.GEO_BLOCKED_COUNTRIES;
    delete process.env.GEO_CLOSE_ONLY_COUNTRIES;
    delete process.env.GEO_CLOSE_ONLY_REGIONS;
  });
});
