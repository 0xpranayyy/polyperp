'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, LogOut, UserRound, X } from 'lucide-react';
import { useStore } from '@/lib/store';
import { usePolymarketWalletClient } from '@/hooks/use-polymarket-wallet-client';
import { isPerpsAccountRegistered, setupPolymarketWallet } from '@/lib/polymarket/session';
import { FundingBuilderAuthorizationError, walletSetupAvailable } from '@/lib/polymarket/funding-client';
import { logAudit } from '@/lib/audit-log';
import { pushToast } from '@/lib/toast-store';
import { Button } from '@/components/ui';
import { useOpsStatus } from '@/lib/ops-status';
import { useFocusTrap } from '@/hooks/use-focus-trap';
import { useAccountRecovery } from '@/hooks/use-account-recovery';

const STEPS = [
  'Sign in to PerpsX with the wallet that owns your Polymarket account.',
  'If needed, PerpsX asks Polymarket to deploy its Deposit Wallet. No funds move.',
  'Perps registration is checked separately before trading can start.',
];

function fundingSetupError(error: unknown): string {
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (current && !seen.has(current)) {
    seen.add(current);
    if (current instanceof FundingBuilderAuthorizationError) {
      const messages: Record<string, string> = {
        authentication_required: 'Your PerpsX sign-in expired. Reconnect your wallet and try again.',
        sign_in_required: 'Confirm the wallet sign-in, then retry wallet setup.',
        beta_access_required: 'This wallet does not currently have PerpsX beta access.',
        beta_unavailable: 'PerpsX could not verify beta access. Check your connection and try again.',
        access_revoked: 'PerpsX access is paused for this wallet. Contact the team if you think this is an error.',
        paused: 'Polymarket wallet setup is temporarily paused. Try again later.',
        rate_limited: 'Too many setup attempts. Wait a minute, then try again.',
        builder_not_configured: 'PerpsX wallet setup is not configured right now. Please contact the team.',
        not_available: 'PerpsX wallet setup is unavailable right now. Please contact the team.',
        signer_rejected: 'PerpsX could not authorize the Polymarket wallet request. Refresh and retry; if it repeats, contact the team.',
        wallet_restricted: 'This wallet cannot create a Deposit Wallet through PerpsX. Contact the team for help.',
        not_allowed: 'Polymarket rejected this setup request. Refresh PerpsX and try again; if it repeats, contact the team.',
        recovery_action_not_allowed: 'Wallet creation is unavailable while this account is in recovery mode.',
        signer_unreachable: 'Could not reach PerpsX wallet authorization. Check your connection and retry.',
        signer_response_invalid: 'PerpsX could not validate the Builder authorization response. Please contact the team.',
        forbidden_origin: 'Wallet authorization failed for this site address. Reopen PerpsX from its official domain.',
      };
      return messages[current.code] ?? 'PerpsX could not authorize the Polymarket wallet request. Refresh and retry; if it repeats, contact the team.';
    }
    current = current instanceof Error ? current.cause : null;
  }
  const raw = error instanceof Error ? error.message : '';
  if (/could not authorize the builder-authenticated request|remote signer rejected/i.test(raw)) {
    return 'PerpsX could not authorize the Polymarket wallet request. Refresh and retry; if it repeats, contact the team.';
  }
  if (/reject|denied|cancel/i.test(raw)) return 'You cancelled the wallet request. Nothing was created; you can retry when ready.';
  return raw || 'Wallet setup failed. Check your connection and retry.';
}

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
  const setWalletSetupDismissedFor = useStore((s) => s.setWalletSetupDismissedFor);
  const { walletClient, address } = usePolymarketWalletClient();
  const { logoutOfPerpsX, disconnectWallet, switchWallet } = useAccountRecovery();
  const signerKey = address?.toLowerCase() ?? null;
  const currentSigner = useRef(signerKey);
  currentSigner.current = signerKey;
  const [busySigner, setBusySigner] = useState<string | null>(null);
  const [waitingSigner, setWaitingSigner] = useState<string | null>(null);
  const busy = !!signerKey && busySigner === signerKey;
  const waitingTooLong = !!signerKey && waitingSigner === signerKey;
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [existing, setExisting] = useState(false);
  const [checkingExisting, setCheckingExisting] = useState(false);
  const [signupRequired, setSignupRequired] = useState(false);
  const [setupAvailable, setSetupAvailable] = useState<boolean | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  useFocusTrap(panelRef, required);

  useEffect(() => {
    if (!required) return;
    let current = true;
    void walletSetupAvailable(true).then((available) => { if (current) setSetupAvailable(available); });
    return () => { current = false; };
  }, [required]);

  if (!required) return null;

  const run = async () => {
    if (!walletClient || !signerKey || busySigner === signerKey) return;
    const requestedSigner = signerKey;
    setBusySigner(requestedSigner);
    setWaitingSigner(null);
    setError(null);
    const waitTimer = window.setTimeout(() => setWaitingSigner(requestedSigner), 20_000);
    try {
      const result = await setupPolymarketWallet(walletClient, setStatus);
      if (currentSigner.current !== requestedSigner) return;
      logAudit('session.open', `Polymarket Deposit Wallet deployed: ${result.wallet}`, { wallet: address });
      if (result.registration === 'registered') {
        pushToast('Your Polymarket account is ready', 'success');
        setWalletSetupDismissedFor(null);
        setRequired(false);
      } else {
        setExisting(true);
        setSignupRequired(true);
        setStatus(null);
      }
    } catch (e) {
      if (currentSigner.current === requestedSigner) setError(fundingSetupError(e));
    } finally {
      window.clearTimeout(waitTimer);
      setBusySigner((current) => current === requestedSigner ? null : current);
      setWaitingSigner((current) => current === requestedSigner ? null : current);
      if (currentSigner.current === requestedSigner) setStatus(null);
    }
  };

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
        setError(null);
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
      <div ref={panelRef} tabIndex={-1} className="relative max-h-[min(88dvh,48rem)] w-full max-w-[460px] overflow-y-auto overscroll-contain focus:outline-none rounded-[20px] border border-white/[0.1] bg-[#111] p-5 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.9)] sm:p-6">
        <button type="button" aria-label="Close wallet setup" onClick={dismissSetup} disabled={checkingExisting}
          className="absolute right-3 top-3 flex h-11 w-11 items-center justify-center rounded-full text-text-muted hover:bg-white/[0.06] hover:text-white disabled:opacity-40 focus-ring">
          <X aria-hidden="true" size={18} />
        </button>
        <h2 id="wallet-setup-title" className="pr-12 text-xl font-semibold tracking-[-0.02em]">Set up your Polymarket wallet</h2>
        <p className="mt-2 text-sm leading-relaxed text-text-muted">
          Polymarket reports that this connected wallet does not yet have a Perps account. PerpsX can help deploy its Deposit Wallet, but Perps registration is a separate step and may require Polymarket signup.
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
        {waitingTooLong && <p role="status" className="mt-4 rounded-xl border border-amber-300/20 bg-amber-300/[0.05] p-3 text-sm leading-relaxed text-amber-100">The wallet request is taking longer than expected. Check your wallet app for a pending prompt. PerpsX is keeping this request open to avoid a duplicate deployment. You can close this panel or switch accounts while it settles.</p>}
        {error && <p role="alert" className="mt-4 text-sm text-red">{error}</p>}
        {setupAvailable === false && <p role="status" className="mt-4 text-sm text-amber-200">PerpsX wallet setup is unavailable right now. Your connected wallet is unchanged; try again later or contact the team. You can still check an existing Polymarket account below.</p>}
        {signupRequired && <div role="status" className="mt-4 space-y-2 rounded-xl border border-amber-300/20 bg-amber-300/[0.06] p-3 text-sm text-amber-100">
          <p>Polymarket has not confirmed Perps registration for this wallet yet. Your Deposit Wallet, if deployed, is separate from Perps account registration.</p>
          <a className="inline-flex min-h-11 items-center font-medium underline underline-offset-4" href="https://polymarket.com/perps" target="_blank" rel="noreferrer">Continue to Polymarket Perps signup ↗</a>
          <p className="text-xs text-amber-100/70">After signup, return here and recheck. Polymarket may take a few seconds to show a new registration.</p>
          <Button size="sm" variant="secondary" loading={checkingExisting} disabled={!address || checkingExisting} onClick={() => void checkConnectedWallet()}>
            I&apos;ve signed up — check again
          </Button>
        </div>}
        {!signupRequired && <Button className="mt-6 w-full" size="lg" loading={busy} disabled={!walletClient || busy || paused || setupAvailable !== true} onClick={() => void run()}>
          {busy ? (status ?? 'Setting up…') : 'Create my Polymarket wallet'}
        </Button>}
        <div className="mt-5 border-t border-white/[0.08] pt-4">
          {!existing ? (
            <button type="button" onClick={() => setExisting(true)} disabled={busy}
              className="text-sm text-text-muted underline-offset-4 transition-colors hover:text-white hover:underline focus-ring rounded">
              I already have a Polymarket account
            </button>
          ) : (
            <div className="space-y-3">
              <p className="text-sm leading-relaxed text-text-muted">
                PerpsX checks the connected wallet with Polymarket. If your account is registered, it will be reused automatically. If it is not, connect the wallet that owns your Polymarket Perps account or complete Polymarket signup first.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" loading={checkingExisting} disabled={!address || checkingExisting} onClick={() => void checkConnectedWallet()}>
                  Check connected wallet
                </Button>
                <Button size="sm" variant="ghost" disabled={checkingExisting} onClick={() => { setExisting(false); setSignupRequired(false); }}>Back</Button>
              </div>
            </div>
          )}
        </div>
        <p className="mt-3 flex items-start gap-2 text-xs text-text-dim">
          <Check aria-hidden="true" size={13} className="mt-0.5 shrink-0" />
          PerpsX never holds your keys or funds. You can use the same wallet on polymarket.com.
        </p>
        <div className="mt-5 border-t border-white/[0.08] pt-3">
          <p className="mb-2 text-xs font-medium text-text-muted">Account recovery</p>
          <div className="grid grid-cols-1 gap-1 sm:grid-cols-3">
            <button type="button" disabled={checkingExisting} onClick={() => void switchWallet()}
              className="flex min-h-11 items-center justify-center gap-2 rounded-lg px-2 text-xs text-text-muted hover:bg-white/[0.05] hover:text-white disabled:opacity-40 focus-ring">
              <UserRound aria-hidden="true" size={14} />Switch wallet
            </button>
            <button type="button" disabled={checkingExisting} onClick={() => void logoutOfPerpsX()}
              className="flex min-h-11 items-center justify-center gap-2 rounded-lg px-2 text-xs text-text-muted hover:bg-white/[0.05] hover:text-white disabled:opacity-40 focus-ring">
              <LogOut aria-hidden="true" size={14} />Log out
            </button>
            <button type="button" disabled={checkingExisting} onClick={() => void disconnectWallet()}
              className="flex min-h-11 items-center justify-center gap-2 rounded-lg px-2 text-xs text-text-muted hover:bg-white/[0.05] hover:text-white disabled:opacity-40 focus-ring">
              <LogOut aria-hidden="true" size={14} />Disconnect
            </button>
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-text-dim">Logging out does not revoke a Polymarket trading key. Revoke it separately in Settings → Privacy.</p>
        </div>
      </div>
    </div>
  );
}
