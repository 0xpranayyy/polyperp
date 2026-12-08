'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePrivy } from '@privy-io/react-auth';
import { ArrowRight, Check, ShieldCheck, Wallet } from 'lucide-react';
import { Dialog } from '@/components/ui/dialog';
import { DEFAULT_TRADE_HREF } from '@/lib/config';
import { pushToast } from '@/lib/toast-store';
import { subscribeWalletAuthPrompt } from '@/lib/wallet-auth-prompt';

export function WalletAuthPrompt() {
  const { login, authenticated, ready } = usePrivy();
  const [open, setOpen] = useState(false);

  useEffect(() => subscribeWalletAuthPrompt(() => setOpen(true)), []);

  const startLogin = () => {
    setOpen(false);
    // Let the PerpsX guide leave the top layer before Privy opens its wallet UI.
    window.setTimeout(() => {
      void (async () => {
        try { await login(); }
        catch { pushToast('Wallet connection could not start. Please try again.', 'error'); }
      })();
    }, 120);
  };

  return (
    <Dialog
      open={open}
      onClose={() => setOpen(false)}
      title={authenticated ? 'Your PerpsX account' : 'Connect to PerpsX'}
      size="sm"
    >
      <div className="px-auth-prompt">
        <div className="px-auth-prompt__icon" aria-hidden="true">
          <Wallet size={22} strokeWidth={1.8} />
        </div>
        <h3 className="px-auth-prompt__title">
          {authenticated ? 'You’re signed in' : 'Your wallet is your account'}
        </h3>
        <p className="px-auth-prompt__copy">
          {authenticated
            ? 'Your PerpsX account is ready. Open the terminal to continue.'
            : 'Connect a wallet to sign in or create your PerpsX account. You can browse markets without connecting.'}
        </p>

        {!authenticated && (
          <div className="px-auth-prompt__steps" aria-label="What happens next">
            <div className="px-auth-prompt__step">
              <span className="px-auth-prompt__step-icon"><Check size={13} /></span>
              <span><strong>Connect a wallet</strong><small>Choose a wallet you control.</small></span>
            </div>
            <div className="px-auth-prompt__step">
              <span className="px-auth-prompt__step-icon"><ShieldCheck size={13} /></span>
              <span><strong>Review each request</strong><small>Trading requires a separate session approval.</small></span>
            </div>
          </div>
        )}

        <div className="px-auth-prompt__actions">
          {authenticated ? (
            <Link href={DEFAULT_TRADE_HREF} onClick={() => setOpen(false)} className="px-auth-prompt__primary">
              Open terminal <ArrowRight size={16} />
            </Link>
          ) : (
            <button type="button" disabled={!ready} onClick={startLogin} className="px-auth-prompt__primary">
              {ready ? 'Continue with wallet' : 'Preparing sign-in'} <ArrowRight size={16} />
            </button>
          )}
          <p>Connecting a wallet alone does not place an order or move funds.</p>
        </div>

        <div className="px-auth-prompt__legal">
          By continuing, you agree to our <Link href="/legal/terms" onClick={() => setOpen(false)}>Terms</Link> and <Link href="/legal/privacy" onClick={() => setOpen(false)}>Privacy Policy</Link>.
        </div>
      </div>
    </Dialog>
  );
}
