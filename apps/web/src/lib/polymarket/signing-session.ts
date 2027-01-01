import { requireSession, getActiveSession, ensureBuilderAttributedSession } from './session';
import { matchesConfiguredAttribution, useBuilderFee } from './builder-fee';
import { TradingError } from '../trading-errors';
import { trackActivity, placedRef } from '../activity-client';

export function checkSigningSession(session: ReturnType<typeof requireSession>, settings: NonNullable<ReturnType<typeof useBuilderFee.getState>['settings']>) {
  if (session !== requireSession() || !matchesConfiguredAttribution(session.builderAttribution, settings)) {
    throw new TradingError('Builder session changed. Refresh before submitting.', 'ATTRIBUTION_UNAVAILABLE');
  }
}

// Protect exits even during a settings outage. Only attempt recovery before signing.
// Never retry a submitted trigger or silently accept a higher fee.
export async function protectiveSession() {
  const original = requireSession();
  const settings = useBuilderFee.getState().settings;
  if (settings && matchesConfiguredAttribution(original.builderAttribution, settings)) return original;
  try {
    await ensureBuilderAttributedSession(true);
  } catch (error) {
    if (original !== getActiveSession()) throw error;
  }
  const current = requireSession();
  if (current.credentials.proxy !== original.credentials.proxy) throw new Error('Trading account changed');
  const expected = useBuilderFee.getState().settings;
  if (current.builderAttribution && (!expected || !matchesConfiguredAttribution(current.builderAttribution, expected))) {
    throw new TradingError('Builder terms changed. Review the fee before submitting.', 'ATTRIBUTION_UNAVAILABLE');
  }
  return current;
}

export function recordTriggers(wallet: string, triggers: {takeProfit?: {orderId: unknown}; stopLoss?: {orderId: unknown}},
  market: string, rate?: number) {
  for (const kind of ['takeProfit', 'stopLoss'] as const) {
    const id = triggers[kind]?.orderId;
    if (id == null) continue;
    trackActivity(wallet, {type: 'order_placed', market, reason: rate ? kind : 'protective_untagged',
      ref: rate ? placedRef(kind, id, rate) : `op:${kind}:${id}:untagged` });
  }
}
