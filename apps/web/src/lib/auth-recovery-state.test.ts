import { describe, expect, it } from 'vitest';
import { getAuthRecoveryState, isAuthSyncAttemptCurrent } from './auth-recovery-state';

describe('getAuthRecoveryState', () => {
  const base = {
    identity: 'did:privy:alice',
    pausedIdentity: null,
    signer: '0xAbC',
    dismissedSigner: null,
    setupRequired: false,
  };

  it('holds automatic sign-in after an explicit logout for the same Privy identity', () => {
    expect(getAuthRecoveryState({ ...base, pausedIdentity: 'did:privy:alice' })).toBe('logout-paused');
  });

  it('does not let one Privy identity pause another identity', () => {
    expect(getAuthRecoveryState({ ...base, pausedIdentity: 'did:privy:bob' })).toBe('continue');
  });

  it('keeps dismissed setup closed for the same normalized signer', () => {
    expect(getAuthRecoveryState({ ...base, dismissedSigner: '0xabc' })).toBe('setup-dismissed');
  });

  it('allows setup to reopen after an explicit retry', () => {
    expect(getAuthRecoveryState({ ...base, dismissedSigner: '0xabc', setupRequired: true })).toBe('continue');
  });

  it('does not block a different signer from continuing setup', () => {
    expect(getAuthRecoveryState({ ...base, dismissedSigner: '0xdef' })).toBe('continue');
  });
});

describe('isAuthSyncAttemptCurrent', () => {
  const attempt = {
    currentSigner: '0xabc',
    currentIdentity: 'did:privy:alice',
    expectedSigner: '0xAbC',
    expectedIdentity: 'did:privy:alice',
    pausedIdentity: null,
  };

  it('accepts the same active wallet and identity', () => {
    expect(isAuthSyncAttemptCurrent(attempt)).toBe(true);
  });

  it('rejects a late completion after logout paused the identity', () => {
    expect(isAuthSyncAttemptCurrent({ ...attempt, pausedIdentity: 'did:privy:alice' })).toBe(false);
  });

  it('rejects a completion from an old signer or identity', () => {
    expect(isAuthSyncAttemptCurrent({ ...attempt, currentSigner: '0xdef' })).toBe(false);
    expect(isAuthSyncAttemptCurrent({ ...attempt, currentIdentity: 'did:privy:bob' })).toBe(false);
  });
});
