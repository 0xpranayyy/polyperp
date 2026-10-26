import { describe, expect, it } from 'vitest';
import { getSessionIndicatorStatus } from './session-indicator-state';

const initial = {
  hasAppSession: true,
  identity: 'connected' as const,
  walletLoading: false,
  walletFailed: false,
  syncInProgress: false,
  restoreState: 'idle' as const,
  sessionConnected: false,
  expired: false,
  nearExpiry: false,
};

describe('session indicator state', () => {
  it('shows checking, not approval needed, while a refresh restore is unresolved', () => {
    expect(getSessionIndicatorStatus({ ...initial, identity: 'loading' })).toBe('checking');
    expect(getSessionIndicatorStatus({ ...initial, restoreState: 'restoring' })).toBe('checking');
    expect(getSessionIndicatorStatus({ ...initial, syncInProgress: true })).toBe('checking');
    expect(getSessionIndicatorStatus({ ...initial, restoreState: 'approval_required', syncInProgress: true })).toBe('checking');
    expect(getSessionIndicatorStatus(initial)).toBe('checking');
  });

  it('shows ready only after a session is active and unexpired', () => {
    expect(getSessionIndicatorStatus({ ...initial, sessionConnected: true })).toBe('ready');
    expect(getSessionIndicatorStatus({ ...initial, sessionConnected: true, nearExpiry: true })).toBe('renewal_due');
  });

  it('shows approval needed only after an explicit missing/expired authorization state', () => {
    expect(getSessionIndicatorStatus({ ...initial, restoreState: 'approval_required' })).toBe('approval_required');
    expect(getSessionIndicatorStatus({ ...initial, expired: true })).toBe('approval_required');
  });

  it('keeps failed checks distinct from missing approval', () => {
    expect(getSessionIndicatorStatus({ ...initial, restoreState: 'failed' })).toBe('unavailable');
    expect(getSessionIndicatorStatus({ ...initial, restoreState: 'timed_out' })).toBe('unavailable');
  });

  it('surfaces a failed mobile signing client as retryable instead of checking forever', () => {
    expect(getSessionIndicatorStatus({ ...initial, walletFailed: true })).toBe('unavailable');
    expect(getSessionIndicatorStatus({ ...initial, walletLoading: true })).toBe('checking');
    expect(getSessionIndicatorStatus({ ...initial, walletFailed: true, syncInProgress: true })).toBe('unavailable');
  });

  it('does not show a session approval prompt after wallet disconnect', () => {
    expect(getSessionIndicatorStatus({ ...initial, identity: 'disconnected' })).toBe('disconnected');
  });
});
