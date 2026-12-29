import { describe, expect, it } from 'vitest';
import { requiresSessionRecovery, SessionRegistrationRejectedError, sessionErrorCategory, sessionErrorMessage } from './session-errors';

describe('session error messages', () => {
  it('explains the per-wallet session limit', () => {
    const message = sessionErrorMessage(new Error('proxy_limit_reached (https://api.perpetuals.polymarket.com/v1/account/proxy)'), 'x');
    expect(message).toMatch(/proxy limit/);
    expect(message).toMatch(/guided recovery screen/);
    expect(message).toMatch(/will not revoke a session automatically/);
    expect(sessionErrorCategory(message)).toBe('session_limit');
    expect(sessionErrorMessage(Object.assign(new Error('Request failed'), { cause: { response: { data: { error: 'proxy_limit_reached' } } } }), 'x')).toMatch(/proxy limit/);
  });

  it('routes a normal proxy creation 422 to guided recovery without claiming a confirmed limit', () => {
    const error = new SessionRegistrationRejectedError();
    expect(sessionErrorCategory(error)).toBe('session_recovery');
    expect(requiresSessionRecovery(error)).toBe(true);
    expect(sessionErrorMessage(error, 'fallback')).toMatch(/response did not confirm that/i);
  });

  it('recognizes cancelled signatures without exposing raw provider diagnostics', () => {
    expect(sessionErrorMessage(new Error('User rejected the request.'), 'x')).toBe('The wallet approval was cancelled. Reopen the approval prompt to try again.');
    expect(sessionErrorMessage({ code: 4001, message: 'Request failed' }, 'x')).toMatch(/approval was cancelled/);
    expect(sessionErrorMessage({ code: -32002, message: 'Request failed' }, 'x')).toMatch(/already open/);
    expect(sessionErrorMessage(new Error('WalletConnect provider disconnected'), 'x')).toMatch(/wallet disconnected/);
    expect(sessionErrorMessage({ status: 422, message: 'Unprocessable Entity' }, 'x')).toMatch(/Polymarket rejected the session creation request/);
    expect(sessionErrorMessage(new Error('Invalid parameters were provided to the RPC method. chainId should be same as current chainId'), 'fallback')).toBe('Switch your wallet to Polygon, then retry the session check.');
    expect(sessionErrorMessage(new Error('Polymarket request timed out'), 'fallback')).toMatch(/did not respond in time/);
    expect(sessionErrorMessage(new Error('network down (https://rpc.example/private) trace=abc'), 'fallback')).toBe('fallback');
    expect(sessionErrorMessage(null, 'fallback')).toBe('fallback');
  });
});
