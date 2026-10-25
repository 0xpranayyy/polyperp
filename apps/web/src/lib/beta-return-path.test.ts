import { describe, expect, it } from 'vitest';
import { betaReturnPathFromLocation, safeBetaReturnPath } from './beta-return-path';

describe('beta return path', () => {
  it('preserves an internal gated route and query string', () => {
    expect(safeBetaReturnPath('/trade/42?tab=chart')).toBe('/trade/42?tab=chart');
    expect(safeBetaReturnPath('/portfolio?period=30d')).toBe('/portfolio?period=30d');
  });

  it('rejects external and non-account destinations', () => {
    expect(safeBetaReturnPath('https://example.com')).toBe('/trade/6');
    expect(safeBetaReturnPath('//example.com')).toBe('/trade/6');
    expect(safeBetaReturnPath('/invite?signin=1')).toBe('/trade/6');
    expect(safeBetaReturnPath('/api/beta/session')).toBe('/trade/6');
  });

  it('uses the default trade route outside the browser', () => {
    expect(betaReturnPathFromLocation()).toBe('/trade/6');
  });
});
