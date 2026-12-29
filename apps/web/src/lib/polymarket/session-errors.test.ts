import { describe, expect, it } from 'vitest';
import { sessionErrorMessage } from './session-errors';

describe('session error messages', () => {
  it('explains the per-wallet session limit', () => {
    const message = sessionErrorMessage(new Error('proxy_limit_reached (https://api.perpetuals.polymarket.com/v1/account/proxy)'), 'x');
    expect(message).toMatch(/trading-session limit/);
    expect(message).toMatch(/PerpsX did not revoke any session/);
    expect(message).toMatch(/other app sessions are left alone/);
    expect(sessionErrorMessage(Object.assign(new Error('Request failed'), { cause: { response: { data: { error: 'proxy_limit_reached' } } } }), 'x')).toMatch(/trading-session limit/);
  });

  it('recognizes cancelled signatures without exposing raw provider diagnostics', () => {
    expect(sessionErrorMessage(new Error('User rejected the request.'), 'x')).toBe('You cancelled the signature in your wallet.');
    expect(sessionErrorMessage(new Error('Invalid parameters were provided to the RPC method. chainId should be same as current chainId'), 'fallback')).toBe('Switch your wallet to Polygon, then retry the session check.');
    expect(sessionErrorMessage(new Error('network down (https://rpc.example/private) trace=abc'), 'fallback')).toBe('fallback');
    expect(sessionErrorMessage(null, 'fallback')).toBe('fallback');
  });
});
