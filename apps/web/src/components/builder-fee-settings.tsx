'use client';

import { useState } from 'react';
import { useStore } from '@/lib/store';
import { getActiveSession } from '@/lib/polymarket/session';
import { formatFeeRate, revokeBuilderFee, useBuilderFee } from '@/lib/polymarket/builder-fee';
import { logAudit } from '@/lib/audit-log';
import { pushToast } from '@/lib/toast-store';
import { Button } from '@/components/ui';

/** Settings → Trading: the PerpsX fee and the trader's consent. Hidden while the fee is off. */
export function BuilderFeeSettingsSection() {
  const token = useStore((s) => s.token);
  const { settings, approved, approvedRate: paid, busy, setPromptOpen } = useBuilderFee();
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
      pushToast('PerpsX fee revoked. New orders will not pay it.', 'info');
    } catch (e) {
      const msg = e instanceof Error ? e.message : '';
      setError(/reject|denied|cancel/i.test(msg) ? 'You cancelled in your wallet. Your approval is unchanged.' : 'The revocation did not go through. Try again in a moment.');
    }
  };

  const status = !token ? 'Connect your wallet to see your approval.'
    : approved === true ? `Approved up to ${formatFeeRate(paid ?? Number(settings.feeRate))}. Current filled orders pay ${rate} to PerpsX on top of Polymarket's fee.`
    : approved === false && paid ? `You approved up to ${formatFeeRate(paid)} earlier, but the current PerpsX fee is ${rate}. Review and approve this higher fee, or revoke.`
    : approved === false ? (settings.required ? 'Not approved. New positions need this approval; closing never does.' : 'Not approved. Your orders do not pay the PerpsX fee.')
    : 'Checking your approval…';

  return (
    <section className="py-5 first:pt-0 last:pb-0 border-b border-border last:border-0">
      <h2 className="text-sm font-semibold text-white mb-3">PerpsX fee</h2>
      <p className="text-xs leading-relaxed text-text-muted mb-3">
        PerpsX charges {rate} of each filled order&apos;s size, collected by Polymarket on top of its own fee. It applies only after you approve it with one wallet signature, and you can revoke it here at any time. Orders already placed keep the terms they were placed with.
      </p>
      <p className="text-sm text-white/85 mb-3" aria-live="polite">{status}</p>
      {error && <p role="alert" className="text-sm text-red mb-3">{error}</p>}
      {token && (approved === true || !!paid) && (
        <Button variant="secondary" size="sm" loading={busy} disabled={busy} onClick={() => void revoke()}>Revoke approval</Button>
      )}
      {token && approved === false && (
        <Button variant="secondary" size="sm" disabled={busy} onClick={() => setPromptOpen(true)}>Review and approve</Button>
      )}
    </section>
  );
}
