import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { captureReferral, clearReferral, pendingReferral, rewardsReferralUrl } from './rewards-client';

describe('Rewards referral links', () => {
  const storage = new Map<string, string>();

  beforeEach(() => {
    storage.clear();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value),
        removeItem: (key: string) => { storage.delete(key); },
      },
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  it('creates the canonical Rewards attribution link without converting it to a beta invite', () => {
    expect(rewardsReferralUrl('https://www.perpsxdex.xyz/', 'ABCD234')).toBe('https://www.perpsxdex.xyz/?ref=ABCD234');
    expect(rewardsReferralUrl('https://www.perpsxdex.xyz', 'ABCD234')).not.toContain('/invite?code=');
  });

  it('captures a valid referral once for a later Rewards join and clears it after use', () => {
    captureReferral('?ref=abCD234');
    expect(pendingReferral()).toBe('ABCD234');
    captureReferral('?ref=XYZ2345');
    expect(pendingReferral()).toBe('ABCD234');
    captureReferral('?ref=invalid');
    expect(pendingReferral()).toBe('ABCD234');
    clearReferral();
    expect(pendingReferral()).toBeNull();
  });
});
