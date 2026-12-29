import { describe, expect, it } from 'vitest';
import { sessionRecoveryPath, requiresSessionRecovery, SessionRegistrationRejectedError, sessionErrorCategory, sessionErrorMessage } from './session-errors';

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
    const error = new SessionRegistrationRejectedError(Object.assign(new Error('Request failed'), { status: 422 }));
    expect(sessionErrorCategory(error)).toBe('session_recovery');
    expect(requiresSessionRecovery(error)).toBe(true);
    expect(sessionErrorMessage(error, 'fallback')).toMatch(/response did not confirm that/i);
  });

  it('preserves Polymarket machine codes so an insufficient-margin response does not send users to session cleanup', () => {
    const error = new SessionRegistrationRejectedError(Object.assign(new Error('Request rejected'), { status: 422, code: 'insufficient_margin' }));
    expect(error.venueCode).toBe('insufficient_margin');
    expect(requiresSessionRecovery(error)).toBe(false);
    expect(sessionErrorMessage(error, 'fallback')).toMatch(/not evidence of a session limit/i);
  });

  it('routes a confirmed proxy limit to full session recovery', () => {
    const error = new SessionRegistrationRejectedError(Object.assign(new Error('Request rejected'), { status: 422, code: 'proxy_limit_reached' }));
    expect(sessionRecoveryPath(error)).toBe('/beta/recovery?reason=session_limit');
    expect(error.venueCode).toBe('proxy_limit_reached');
    expect(sessionErrorCategory(error)).toBe('session_limit');
    expect(requiresSessionRecovery(error)).toBe(true);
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
