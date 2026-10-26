export type AuthRecoveryState = 'continue' | 'logout-paused' | 'setup-dismissed';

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
