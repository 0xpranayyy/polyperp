'use client';

import { useState } from 'react';
import { useStore } from '@/lib/store';
import { getActiveSession } from '@/lib/polymarket/session';
import { approveBuilderFee, formatFeeRate, revokeBuilderFee, useBuilderFee } from '@/lib/polymarket/builder-fee';
import { logAudit } from '@/lib/audit-log';
import { pushToast } from '@/lib/toast-store';
import { Button } from '@/components/ui';

/** Settings → Trading: the PerpsX fee and the trader's consent. Hidden while the fee is off. */
export function BuilderFeeSettingsSection() {
  const token = useStore((s) => s.token);
  const { settings, approved, approvedRate: paid, busy } = useBuilderFee();
  const [error, setError] = useState<string | null>(null);
  if (!settings) return null;
  const rate = formatFeeRate(settings.feeRate);

  const revoke = async () => {
    const session = getActiveSession();
    if (!session) { setError('Open a trading session first: connect your wallet.'); return; }
    setError(null);
    try {
      await revokeBuilderFee(session);
      logAudit('builder_fee', 'Revoked the PerpsX fee', { ok: true });
      pushToast('PerpsX fee revoked. New opening or increasing orders are paused.', 'info');
    } catch (e) {
      const msg = e instanceof Error ? e.message : '';
      setError(/reject|denied|cancel/i.test(msg) ? 'You cancelled in your wallet. Your approval is unchanged.' : 'The revocation did not go through. Try again in a moment.');
    }
  };

  const approve = async () => {
    const session = getActiveSession();
    if (!session) { setError('Open a Polymarket trading session first.'); return; }
    setError(null);
    try {
      await approveBuilderFee(session);
      logAudit('builder_fee', `Approved the PerpsX fee (${rate})`, { ok: true });
    } catch (e) {
      const msg = e instanceof Error ? e.message : '';
      setError(/reject|denied|cancel/i.test(msg)
        ? 'Wallet approval was cancelled. No fee was charged.'
        : 'Wallet approval could not be completed. No fee was charged. Try again when ready.');
    }
  };

  const status = !token ? 'Connect your wallet to see your approval.'
    : approved === true ? `Approved up to ${formatFeeRate(paid ?? Number(settings.feeRate))}. Current filled orders pay ${rate} to PerpsX on top of Polymarket's fee.`
    : approved === false && paid ? `You approved up to ${formatFeeRate(paid)} earlier, but the current PerpsX fee is ${rate}. Review and approve this higher fee, or revoke.`
    : approved === false ? 'Not approved. New opening or increasing orders are paused; reduce-only orders still require the tagged PerpsX session.'
    : 'Checking your approval…';

  return (
    <section className="py-5 first:pt-0 last:pb-0 border-b border-border last:border-0">
      <h2 className="text-sm font-semibold text-white mb-3">PerpsX fee</h2>
      <p className="text-xs leading-relaxed text-text-muted mb-3">
        PerpsX charges {rate} of each filled order&apos;s notional, in addition to Polymarket&apos;s fee. Polymarket collects both fees. Review the <a href="/legal/fees" className="underline underline-offset-2 hover:text-white">Fees page</a> before trading. Approval takes one wallet signature. Revoking it pauses new opening or increasing orders until you approve again. Reduce-only orders do not need fee approval, but every order still requires the tagged PerpsX session. Orders already placed keep the terms they were placed with.
      </p>
      <p className="text-sm text-white/85 mb-3" aria-live="polite">{status}</p>
      {error && <p role="alert" className="text-sm text-red mb-3">{error}</p>}
      {token && (approved === true || !!paid) && (
        <Button variant="secondary" size="sm" loading={busy} disabled={busy} onClick={() => void revoke()}>Revoke approval</Button>
      )}
      {token && approved === false && (
        <Button variant="secondary" size="sm" loading={busy} disabled={busy} onClick={() => void approve()}>Approve in wallet</Button>
      )}
    </section>
  );
}
