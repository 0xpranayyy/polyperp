import { describe, expect, it } from 'vitest';
import { sessionErrorMessage } from './session-errors';

describe('session error messages', () => {
  it('explains the per-wallet session limit', () => {
    expect(sessionErrorMessage(new Error('proxy_limit_reached (https://api.perpetuals.polymarket.com/v1/account/proxy)'), 'x')).toMatch(/too many active trading sessions/);
  });

  it('recognizes a cancelled signature and passes other errors through', () => {
    expect(sessionErrorMessage(new Error('User rejected the request.'), 'x')).toBe('You cancelled the signature in your wallet.');
    expect(sessionErrorMessage(new Error('network down'), 'x')).toBe('network down');
    expect(sessionErrorMessage(null, 'fallback')).toBe('fallback');
  });
});
