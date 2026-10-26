import type { SessionRestoreState } from '@/lib/polymarket/session';

export type SessionIndicatorStatus =
  | 'hidden'
  | 'disconnected'
  | 'checking'
  | 'ready'
  | 'approval_required'
  | 'renewal_due'
  | 'unavailable';

export type SessionIdentityState = 'loading' | 'connected' | 'disconnected';

export function getSessionIndicatorStatus(input: {
  hasAppSession: boolean;
  identity: SessionIdentityState;
  walletLoading: boolean;
  walletFailed: boolean;
  syncInProgress: boolean;
  restoreState: SessionRestoreState;
  sessionConnected: boolean;
  expired: boolean;
  nearExpiry: boolean;
}): SessionIndicatorStatus {
  if (!input.hasAppSession) return 'hidden';
  if (input.sessionConnected && !input.expired && !input.nearExpiry) return 'ready';
  if (input.identity === 'disconnected') return 'disconnected';
  // A failed signer client is actionable even if an auth-sync path left its
  // last restore state at idle. Do not strand mobile users in a spinner.
  if (input.walletFailed) return 'unavailable';
  if (input.syncInProgress || input.walletLoading || input.identity === 'loading' || input.restoreState === 'restoring') return 'checking';
  if (input.restoreState === 'failed' || input.restoreState === 'timed_out') return 'unavailable';
  if (input.restoreState === 'approval_required' || input.expired) return 'approval_required';
  if (input.nearExpiry) return 'renewal_due';

  // `idle` with an authenticated wallet and no in-memory session is ambiguous
  // until WalletAuthSync has finished checking saved credentials and access.
  // Never turn that initial/unknown state into an approval prompt.
  return 'checking';
}
