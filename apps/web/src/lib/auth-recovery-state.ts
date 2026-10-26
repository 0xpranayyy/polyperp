export type AuthRecoveryState = 'continue' | 'logout-paused' | 'setup-dismissed';

export type AuthSyncGateReason =
  | 'beta_access_required'
  | 'admin_route'
  | 'wallet_client_not_ready'
  | 'existing_session_connected'
  | 'wallet_setup_required'
  | 'saved_session_not_available';

export type AuthSyncRouteCategory = 'admin' | 'invite' | 'auth' | 'trade' | 'other';

/** Classify the explicit post-entitlement gates without exposing wallet identity. */
export function getAuthSyncRouteCategory(pathname: string | null): AuthSyncRouteCategory {
  if (pathname === '/admin' || pathname?.startsWith('/admin/') === true) return 'admin';
  if (pathname === '/invite' || pathname?.startsWith('/invite/') === true) return 'invite';
  if (pathname === '/auth' || pathname?.startsWith('/auth/') === true) return 'auth';
  if (pathname === '/' || pathname?.startsWith('/trade') === true) return 'trade';
  return 'other';
}

/** Select the first auth-sync gate that prevents credential lookup. */
export function getAuthSyncGateReason(input: {
  routeCategory: AuthSyncRouteCategory;
  betaEntitled: boolean;
  recoveryOnly: boolean;
  walletClientReady: boolean;
  setupRequired: boolean;
  existingSessionConnected: boolean;
}): AuthSyncGateReason | null {
  if (!input.betaEntitled && !input.recoveryOnly) return 'beta_access_required';
  if (input.routeCategory === 'admin') return 'admin_route';
  if (!input.walletClientReady) return 'wallet_client_not_ready';
  if (input.existingSessionConnected) return 'existing_session_connected';
  if (input.setupRequired) return 'wallet_setup_required';
  return null;
}

/** Keep explicit account recovery choices stable across auth-sync rerenders. */
export function getAuthRecoveryState(input: {
  identity: string | null;
  pausedIdentity: string | null;
  signer: string;
  dismissedSigner: string | null;
  setupRequired: boolean;
}): AuthRecoveryState {
  if (input.identity && input.pausedIdentity === input.identity) return 'logout-paused';
  if (input.dismissedSigner === input.signer.toLowerCase() && !input.setupRequired) return 'setup-dismissed';
  return 'continue';
}

/** Late async auth completions must not restore an account after explicit logout. */
export function isAuthSyncAttemptCurrent(input: {
  currentSigner: string | null;
  currentIdentity: string | null;
  expectedSigner: string;
  expectedIdentity: string | null;
  pausedIdentity: string | null;
}): boolean {
  return input.currentSigner === input.expectedSigner.toLowerCase()
    && input.currentIdentity === input.expectedIdentity
    && (!input.expectedIdentity || input.pausedIdentity !== input.expectedIdentity);
}
