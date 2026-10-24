'use client';

import { useSyncExternalStore } from 'react';

export type BetaClientStatus = 'checking' | 'active' | 'invite_required' | 'recovery_only' | 'error';
let status: BetaClientStatus = 'checking';
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); };
const snapshot = () => status;
const serverSnapshot = (): BetaClientStatus => 'checking';

export function setBetaClientStatus(next: BetaClientStatus) {
  if (status === next) return;
  status = next;
  for (const listener of listeners) listener();
}

export function useBetaClientStatus() {
  return useSyncExternalStore(subscribe, snapshot, serverSnapshot);
}

/** Client-side last-mile guard; server APIs and page layouts remain authoritative. */
export function assertBetaClientAction(action: 'new-risk' | 'recovery') {
  if (status === 'active') return;
  if (status === 'recovery_only' && action === 'recovery') return;
  if (status === 'checking' || status === 'error') throw new Error('PerpsX access could not be confirmed. Reconnect and try again.');
  if (status === 'recovery_only') throw new Error('Beta access is not active. You can close exposure and withdraw funds, but cannot add risk.');
  throw new Error('An active PerpsX beta invitation is required to use this feature.');
}
