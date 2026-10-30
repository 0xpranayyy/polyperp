import { describe, expect, it } from 'vitest';
import { builderTraderFingerprint } from './builder-trader-fingerprint';

describe('builder trader fingerprint', () => {
  it('normalizes wallet casing and creates a keyed, non-address identifier', () => {
    const lower = builderTraderFingerprint('0x' + 'ab'.repeat(20), 'test-secret-with-at-least-32-characters');
    const upper = builderTraderFingerprint('0x' + 'AB'.repeat(20), 'test-secret-with-at-least-32-characters');
    expect(lower).toBe(upper);
    expect(lower).toMatch(/^[0-9a-f]{64}$/);
    expect(lower).not.toContain('ab'.repeat(20));
  });

  it('does not match across worker hash secrets', () => {
    const address = '0x' + 'ab'.repeat(20);
    expect(builderTraderFingerprint(address, 'test-secret-with-at-least-32-characters'))
      .not.toBe(builderTraderFingerprint(address, 'different-secret-with-at-least-32-chars'));
  });

  it('rejects malformed wallet addresses and short secrets', () => {
    expect(() => builderTraderFingerprint('not-an-address', 'test-secret-with-at-least-32-characters')).toThrow();
    expect(() => builderTraderFingerprint('0x' + 'ab'.repeat(20), 'short')).toThrow();
  });
});
