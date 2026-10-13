'use client';

import { useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { useStore } from '@/lib/store';
import { usePolymarketWalletClient } from '@/hooks/use-polymarket-wallet-client';
import { setupPolymarketWallet, rememberOwnWalletAccount } from '@/lib/polymarket/session';
import { logAudit } from '@/lib/audit-log';
import { pushToast } from '@/lib/toast-store';
import { Button } from '@/components/ui';
import { useOpsStatus } from '@/lib/ops-status';
import { useFocusTrap } from '@/hooks/use-focus-trap';

const STEPS = [
  'Sign in once with your wallet. No funds move and there is no gas.',
  'PerpsX asks Polymarket to create your wallet. Gas is covered.',
  'Your trading session opens on that wallet.',
];

/**
 * First-time setup for a signer with no Polymarket account: create their
 * Polymarket Deposit Wallet (the same smart wallet polymarket.com creates),
 * then open the trading session on it. Shown instead of silently trading as
 * the bare connected wallet.
 */
export function WalletSetupPrompt() {
  const required = useStore((s) => s.walletSetupRequired);
  const paused = useOpsStatus((s) => s.walletSetupPaused);
  const setRequired = useStore((s) => s.setWalletSetupRequired);
  const { walletClient, address } = usePolymarketWalletClient();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [existing, setExisting] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  useFocusTrap(panelRef, required);

  if (!required) return null;

  const run = async () => {
    if (!walletClient) return;
    setBusy(true);
    setError(null);
    try {
      const wallet = await setupPolymarketWallet(walletClient, setStatus);
      logAudit('session.open', `Polymarket wallet ready: ${wallet}`, { wallet: address });
      pushToast('Your Polymarket wallet is ready', 'success');
      // Hand back to the session sync, which now opens on the new wallet.
      setRequired(false);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Wallet setup failed';
      setError(/reject|denied|cancel/i.test(msg) ? 'You cancelled in your wallet. Nothing was created.' : msg);
    } finally {
      setBusy(false);
      setStatus(null);
    }
  };

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="wallet-setup-title"
      className="fixed inset-0 z-[80] flex items-end justify-center bg-black/70 p-3 backdrop-blur-sm sm:items-center">
      <div ref={panelRef} tabIndex={-1} className="w-full max-w-[460px] focus:outline-none rounded-[20px] border border-white/[0.1] bg-[#111] p-6 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.9)]">
        <h2 id="wallet-setup-title" className="text-xl font-semibold tracking-[-0.02em]">Set up your Polymarket wallet</h2>
        <p className="mt-2 text-sm leading-relaxed text-text-muted">
          This wallet has no Polymarket account yet. Like polymarket.com, PerpsX creates a Polymarket wallet that your connected wallet controls. Your collateral and positions live there.
        </p>
        <ol className="mt-5 space-y-2.5">
          {STEPS.map((s, i) => (
            <li key={s} className="flex gap-3 text-sm text-white/80">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-white/[0.15] font-data text-[11px] tabular-nums">{i + 1}</span>
              {s}
            </li>
          ))}
        </ol>
        {paused && <p role="status" className="mt-4 text-sm text-amber-300">Wallet setup is paused for maintenance. Nothing has been created; please try again later.</p>}
        {error && <p role="alert" className="mt-4 text-sm text-red">{error}</p>}
        <Button className="mt-6 w-full" size="lg" loading={busy} disabled={!walletClient || busy || paused} onClick={() => void run()}>
          {busy ? (status ?? 'Setting up…') : 'Create my Polymarket wallet'}
        </Button>
        <div className="mt-5 border-t border-white/[0.08] pt-4">
          {!existing ? (
            <button type="button" onClick={() => setExisting(true)} disabled={busy}
              className="text-sm text-text-muted underline-offset-4 transition-colors hover:text-white hover:underline focus-ring rounded">
              I already trade on PerpsX with this wallet
            </button>
          ) : (
            <div className="space-y-3">
              <p className="text-sm leading-relaxed text-text-muted">
                If you traded on PerpsX before, your balance and positions are on this wallet&apos;s own address{address ? ` (${address.slice(0, 6)}…${address.slice(-4)})` : ''}. Continue with that account; you can create a Polymarket wallet later from the Wallet page.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" disabled={!address} onClick={() => {
                  if (!address) return;
                  rememberOwnWalletAccount(address);
                  logAudit('session.open', 'Continued with the existing PerpsX account on the connected wallet', { wallet: address });
                  setRequired(false);
                }}>Continue with my existing account</Button>
                <Button size="sm" variant="ghost" onClick={() => setExisting(false)}>Back</Button>
              </div>
            </div>
          )}
        </div>
        <p className="mt-3 flex items-start gap-2 text-xs text-text-dim">
          <Check aria-hidden="true" size={13} className="mt-0.5 shrink-0" />
          PerpsX never holds your keys or funds. You can use the same wallet on polymarket.com.
        </p>
      </div>
    </div>
  );
}
