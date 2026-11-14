'use client';

import { useRef, useState } from 'react';
import { Check, ExternalLink, LogOut, UserRound, X } from 'lucide-react';
import { useStore } from '@/lib/store';
import { usePolymarketWalletClient } from '@/hooks/use-polymarket-wallet-client';
import { isPerpsAccountRegistered } from '@/lib/polymarket/session';
import { pushToast } from '@/lib/toast-store';
import { Button } from '@/components/ui';
import { useFocusTrap } from '@/hooks/use-focus-trap';
import { useAccountRecovery } from '@/hooks/use-account-recovery';

const POLYMARKET_SIGNUP_URL = 'https://polymarket.com?via=perpsxdex';

/** Direct new users to create their account on Polymarket, then return with the same wallet. */
export function WalletSetupPrompt() {
  const required = useStore((s) => s.walletSetupRequired);
  const setRequired = useStore((s) => s.setWalletSetupRequired);
  const setWalletSetupDismissedFor = useStore((s) => s.setWalletSetupDismissedFor);
  const { address } = usePolymarketWalletClient();
  const { logoutOfPerpsX, disconnectWallet, switchWallet } = useAccountRecovery();
  const [error, setError] = useState<string | null>(null);
  const [existing, setExisting] = useState(false);
  const [checkingExisting, setCheckingExisting] = useState(false);
  const [signupRequired, setSignupRequired] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  useFocusTrap(panelRef, required);

  if (!required) return null;

  const checkConnectedWallet = async () => {
    if (!address || checkingExisting) return;
    setCheckingExisting(true);
    setError(null);
    try {
      const registration = await isPerpsAccountRegistered(address);
      if (registration === 'unknown') {
        setError('Could not check Polymarket Perps registration. Check your connection and retry.');
      } else if (registration === 'registered') {
        pushToast('Existing Polymarket Perps account found', 'success');
        setWalletSetupDismissedFor(null);
        setRequired(false);
      } else {
        setSignupRequired(true);
      }
    } catch {
      setError('Could not check Polymarket Perps registration. Check your connection and retry.');
    } finally {
      setCheckingExisting(false);
    }
  };

  const dismissSetup = () => {
    setWalletSetupDismissedFor(address ?? null);
    setRequired(false);
  };

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="wallet-setup-title"
      className="fixed inset-0 z-[80] flex items-end justify-center bg-black/70 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur-sm sm:items-center sm:py-6">
      <div ref={panelRef} tabIndex={-1} className="relative max-h-[min(88dvh,48rem)] w-full max-w-[460px] overflow-y-auto overscroll-contain rounded-[20px] border border-white/[0.1] bg-[#111] p-5 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.9)] focus:outline-none sm:p-6">
        <button type="button" aria-label="Close wallet setup" onClick={dismissSetup} disabled={checkingExisting}
          className="absolute right-3 top-3 flex h-11 w-11 items-center justify-center rounded-full text-text-muted hover:bg-white/[0.06] hover:text-white disabled:opacity-40 focus-ring">
          <X aria-hidden="true" size={18} />
        </button>
        <h2 id="wallet-setup-title" className="pr-12 text-xl font-semibold tracking-[-0.02em]">Create your Polymarket account</h2>
        <p className="mt-2 text-sm leading-relaxed text-text-muted">
          PerpsX uses your Polymarket Perps account. If you are new to Polymarket, create or finish your account there first, then return and connect the same wallet here.
        </p>
        <a href={POLYMARKET_SIGNUP_URL} target="_blank" rel="noopener noreferrer"
          className="mt-5 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-brand px-5 text-sm font-semibold text-black transition hover:brightness-105 focus-ring">
          Continue to Polymarket <ExternalLink aria-hidden="true" size={15} />
        </a>
        {signupRequired && <div role="status" className="mt-4 space-y-2 rounded-xl border border-amber-300/20 bg-amber-300/[0.06] p-3 text-sm text-amber-100">
          <p>Polymarket has not confirmed Perps registration for this wallet yet. Finish signup on Polymarket, then check again.</p>
        </div>}
        {error && <p role="alert" className="mt-4 text-sm text-red">{error}</p>}
        <div className="mt-5 border-t border-white/[0.08] pt-4">
          {!existing ? (
            <button type="button" onClick={() => setExisting(true)} disabled={checkingExisting}
              className="rounded text-sm text-text-muted underline-offset-4 transition-colors hover:text-white hover:underline focus-ring">
              I already have a Polymarket account
            </button>
          ) : (
            <div className="space-y-3">
              <p className="text-sm leading-relaxed text-text-muted">Reconnect the wallet that owns your Polymarket Perps account, then verify its registration here.</p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" loading={checkingExisting} disabled={!address || checkingExisting} onClick={() => void checkConnectedWallet()}>Check connected wallet</Button>
                <Button size="sm" variant="ghost" disabled={checkingExisting} onClick={() => { setExisting(false); setSignupRequired(false); }}>Back</Button>
              </div>
            </div>
          )}
        </div>
        <p className="mt-3 flex items-start gap-2 text-xs text-text-dim"><Check aria-hidden="true" size={13} className="mt-0.5 shrink-0" />PerpsX never holds your keys or funds. Use the same wallet on Polymarket and PerpsX.</p>
        <div className="mt-5 border-t border-white/[0.08] pt-3">
          <p className="mb-2 text-xs font-medium text-text-muted">Account recovery</p>
          <div className="grid grid-cols-1 gap-1 sm:grid-cols-3">
            <button type="button" disabled={checkingExisting} onClick={() => void switchWallet()} className="flex min-h-11 items-center justify-center gap-2 rounded-lg px-2 text-xs text-text-muted hover:bg-white/[0.05] hover:text-white disabled:opacity-40 focus-ring"><UserRound aria-hidden="true" size={14} />Switch wallet</button>
            <button type="button" disabled={checkingExisting} onClick={() => void logoutOfPerpsX()} className="flex min-h-11 items-center justify-center gap-2 rounded-lg px-2 text-xs text-text-muted hover:bg-white/[0.05] hover:text-white disabled:opacity-40 focus-ring"><LogOut aria-hidden="true" size={14} />Log out</button>
            <button type="button" disabled={checkingExisting} onClick={() => void disconnectWallet()} className="flex min-h-11 items-center justify-center gap-2 rounded-lg px-2 text-xs text-text-muted hover:bg-white/[0.05] hover:text-white disabled:opacity-40 focus-ring"><LogOut aria-hidden="true" size={14} />Disconnect</button>
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-text-dim">Logging out does not revoke a Polymarket trading key. Revoke it separately in Settings → Privacy.</p>
        </div>
      </div>
    </div>
  );
}
