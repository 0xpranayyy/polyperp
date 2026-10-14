'use client';

import { useRef, useState } from 'react';
import { useStore } from '@/lib/store';
import { getActiveSession } from '@/lib/polymarket/session';
import { approveBuilderFee, formatFeeRate, useBuilderFee } from '@/lib/polymarket/builder-fee';
import { useFocusTrap } from '@/hooks/use-focus-trap';
import { logAudit } from '@/lib/audit-log';
import { pushToast } from '@/lib/toast-store';
import { Button } from '@/components/ui';

/**
 * Asks once for the trader's consent to the PerpsX builder fee. Only shown
 * when the fee is switched on, a trading session is open, and the trader has
 * not approved the current rate. Consent is the trader's signature at the
 * venue; nothing is charged until they give it.
 */
export function BuilderFeePrompt() {
  const token = useStore((s) => s.token);
  const { settings, promptOpen, busy, dismiss } = useBuilderFee();
  const [error, setError] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const open = !!token && !!settings && promptOpen;
  useFocusTrap(panelRef, open);

  if (!open || !settings) return null;
  const rate = formatFeeRate(settings.feeRate);

  const approve = async () => {
    const session = getActiveSession();
    if (!session) { setError('Your trading session is not open. Reconnect your wallet and try again.'); return; }
    setError(null);
    try {
      await approveBuilderFee(session);
      logAudit('builder_fee', `Approved the PerpsX fee (${rate})`, { ok: true });
      pushToast(`PerpsX fee approved (${rate})`, 'success');
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Approval failed';
      setError(/reject|denied|cancel/i.test(msg) ? 'You cancelled in your wallet. Nothing was approved.' : 'The approval did not go through. Nothing was charged. Try again in a moment.');
    }
  };

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="builder-fee-title" onKeyDown={(e) => { if (e.key === 'Escape' && !busy) dismiss(); }}
      className="fixed inset-0 z-[80] flex items-end justify-center bg-black/70 p-3 backdrop-blur-sm sm:items-center">
      <div ref={panelRef} tabIndex={-1} className="w-full max-w-[460px] rounded-[20px] border border-white/[0.1] bg-[#111] p-6 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.9)] focus:outline-none">
        <h2 id="builder-fee-title" className="text-xl font-semibold tracking-[-0.02em]">Approve the PerpsX fee</h2>
        <p className="mt-2 text-sm leading-relaxed text-text-muted">
          PerpsX charges <span className="text-white font-medium">{rate}</span> of each filled order&apos;s size, on top of Polymarket&apos;s own trading fee. It pays for building and running PerpsX.
        </p>
        <ul className="mt-5 space-y-2.5 text-sm text-white/80">
          <li>• Charged by Polymarket only when an order fills. Nothing is charged for approving.</li>
          <li>• One signature in your wallet. No funds move and there is no gas.</li>
          <li>• Revoke any time in Settings → Trading.</li>
        </ul>
        {settings.required && (
          <p className="mt-4 text-sm text-text-muted">New positions on PerpsX need this approval. Closing positions and cancelling orders never do.</p>
        )}
        {error && <p role="alert" className="mt-4 text-sm text-red">{error}</p>}
        <Button className="mt-6 w-full" size="lg" loading={busy} disabled={busy} onClick={() => void approve()}>
          {busy ? 'Confirm in your wallet…' : `Approve ${rate} fee`}
        </Button>
        <button type="button" onClick={dismiss} disabled={busy}
          className="mt-3 w-full rounded py-2 text-sm text-text-muted transition-colors hover:text-white focus-ring">
          Not now
        </button>
        <p className="mt-3 text-xs text-text-dim">
          See <a href="/legal/fees" className="underline underline-offset-2 hover:text-white">Fees</a> for how it works.
        </p>
      </div>
    </div>
  );
}
