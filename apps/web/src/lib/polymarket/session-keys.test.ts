import { describe, expect, it } from 'vitest';
import { AGENT_SESSION_LABEL, expiredLabelled, isProxyLimitError, PROXY_LIMIT, savedSessionKeyState, savedSessionRequestFailure, SESSION_LABEL, slotsToFree, toSessionKeys } from './session-keys';

const NOW = 1_800_000_000_000;
const H = 3_600_000;
const key = (n: number, label: string | null, expiresAt: number) => ({ proxy: `0x${String(n).padStart(40, '0')}`, label, expiresAt });
const CURRENT = key(99, null, NOW + H).proxy;

describe('toSessionKeys', () => {
  it('keeps expired keys and marks them', () => {
    const keys = toSessionKeys([key(1, SESSION_LABEL, NOW - H), key(2, SESSION_LABEL, NOW + H), key(99, null, NOW + H)], CURRENT, NOW);
    expect(keys.map((k) => [k.proxy.slice(-1), k.expired, k.current, k.perpsx])).toEqual([
      ['9', false, true, false],
      ['2', false, false, true],
      ['1', true, false, true],
    ]);
  });
});

describe('slotsToFree', () => {
  it('deletes every expired labelled key, from any app, and nothing live', () => {
    const keys = toSessionKeys([
      key(1, SESSION_LABEL, NOW - H), key(2, 'polymarket.com', NOW - H), key(3, 'polymarket.com', NOW + H),
      key(4, SESSION_LABEL, NOW + H), key(5, null, NOW - H),
    ], CURRENT, NOW);
    expect(slotsToFree(keys).map((k) => k.proxy.slice(-1)).sort()).toEqual(['1', '2']);
    expect(expiredLabelled(keys)).toHaveLength(2);
  });

  it('when all are live and full, signs out only the oldest PerpsX key', () => {
    const raw = Array.from({ length: PROXY_LIMIT }, (_, i) => key(i + 1, i < 4 ? 'polymarket.com' : SESSION_LABEL, NOW + (i + 1) * H));
    const freed = slotsToFree(toSessionKeys(raw, CURRENT, NOW));
    expect(freed.map((k) => k.proxy.slice(-1))).toEqual(['5']);
  });

  it('frees nothing below the limit or when only other apps hold slots', () => {
    expect(slotsToFree(toSessionKeys([key(1, SESSION_LABEL, NOW + H)], CURRENT, NOW))).toEqual([]);
    const others = Array.from({ length: PROXY_LIMIT }, (_, i) => key(i + 1, 'polymarket.com', NOW + H));
    expect(slotsToFree(toSessionKeys(others, CURRENT, NOW))).toEqual([]);
  });
});

describe('agent keys', () => {
  it('is told apart from a browser key', () => {
    const [agent] = toSessionKeys([key(1, AGENT_SESSION_LABEL, NOW + H)], CURRENT, NOW);
    expect([agent.agent, agent.perpsx, agent.expired]).toEqual([true, false, false]);
    const [browser] = toSessionKeys([key(2, SESSION_LABEL, NOW + H)], CURRENT, NOW);
    expect([browser.agent, browser.perpsx]).toEqual([false, true]);
  });

  it('carries its own label, which browser keys never reuse', () => {
    expect(AGENT_SESSION_LABEL).not.toBe(SESSION_LABEL);
  });

  it('is never sacrificed to free a slot for a browser session', () => {
    // Every slot taken, all live, and the only non-current keys are agent keys:
    // freeing must come back empty rather than cutting an agent off mid-trade.
    const raw = Array.from({ length: PROXY_LIMIT }, (_, i) => key(i + 1, AGENT_SESSION_LABEL, NOW + (i + 1) * H));
    expect(slotsToFree(toSessionKeys(raw, CURRENT, NOW))).toEqual([]);
  });

  it('loses to a browser key only once it has expired', () => {
    const keys = toSessionKeys([key(1, AGENT_SESSION_LABEL, NOW - H), key(2, AGENT_SESSION_LABEL, NOW + H)], CURRENT, NOW);
    expect(slotsToFree(keys).map((k) => k.proxy.slice(-1))).toEqual(['1']);
    expect(expiredLabelled(keys).map((k) => k.proxy.slice(-1))).toEqual(['1']);
  });
});

it('recognizes the limit error', () => {
  expect(isProxyLimitError(new Error('proxy_limit_reached (https://api.perpetuals.polymarket.com/v1/account/proxy)'))).toBe(true);
  expect(isProxyLimitError(Object.assign(new Error('Request failed'), { cause: { response: { data: { error: 'proxy_limit_reached' } } } }))).toBe(true);
  expect(isProxyLimitError(new Error('network down'))).toBe(false);
});

describe('saved session validation', () => {
  it('resumes only a matching, unexpired key', () => {
    const keys = toSessionKeys([key(8, SESSION_LABEL, NOW + H)], CURRENT, NOW);
    expect(savedSessionKeyState(keys, key(8, SESSION_LABEL, NOW).proxy)).toBe('valid');
    expect(savedSessionKeyState(keys, key(9, SESSION_LABEL, NOW).proxy)).toBe('invalid');
    expect(savedSessionKeyState(toSessionKeys([key(8, SESSION_LABEL, NOW - H)], CURRENT, NOW), key(8, SESSION_LABEL, NOW).proxy)).toBe('invalid');
  });

  it('treats only authorization responses as proof of revocation', () => {
    expect(savedSessionRequestFailure(401)).toBe('invalid');
    expect(savedSessionRequestFailure(403)).toBe('invalid');
    expect(savedSessionRequestFailure(429)).toBe('unavailable');
    expect(savedSessionRequestFailure(503)).toBe('unavailable');
    expect(savedSessionRequestFailure(null)).toBe('unavailable');
  });
});
