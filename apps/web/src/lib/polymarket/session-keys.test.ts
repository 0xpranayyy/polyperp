import { describe, expect, it } from 'vitest';
import { AGENT_SESSION_LABEL, otherPerpsxSessions, savedSessionKeyState, savedSessionRequestFailure, SESSION_LABEL, toSessionKeys } from './session-keys';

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

});

describe('bulk session revocation scope', () => {
  it('includes only PerpsX sessions on other browsers, including expired PerpsX keys', () => {
    const keys = toSessionKeys([
      key(1, SESSION_LABEL, NOW - H),
      key(2, 'polymarket.com', NOW + H),
      key(3, AGENT_SESSION_LABEL, NOW + H),
      key(4, SESSION_LABEL, NOW + H),
      key(99, SESSION_LABEL, NOW + H),
    ], CURRENT, NOW);
    expect(otherPerpsxSessions(keys).map((session) => session.proxy.slice(-1))).toEqual(['4', '1']);
  });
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
