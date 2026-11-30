'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, CheckCircle2, Compass, Shield, Wallet } from 'lucide-react';
import { useStore } from '@/lib/store';
import { api } from '@/lib/api';
import { Button, Card } from '@/components/ui';
import { BrandMark } from '@/components/brand/logo';
import { safeBetaReturnPath } from '@/lib/beta-return-path';
import { completeFirstRun, hasCompletedFirstRun, readFirstRunStep, saveFirstRunStep } from '@/lib/first-run-onboarding';

const STEP_TITLES = ['Welcome', 'Explore', 'Risk & terms', 'Your wallet', 'Ready when you are'];
const STEP_ICONS = [Compass, Compass, Shield, Wallet, CheckCircle2];
const LAST_STEP = STEP_TITLES.length - 1;

export default function OnboardingPage() {
  const router = useRouter();
  const token = useStore((store) => store.token);
  const user = useStore((store) => store.user);
  const hasHydrated = useStore((store) => store._hasHydrated);
  const refreshUser = useStore((store) => store.refreshUser);
  const [ready, setReady] = useState(false);
  const [step, setStep] = useState(0);
  const [acknowledged, setAcknowledged] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const nextPath = useMemo(() => {
    if (typeof window === 'undefined') return '/trade/6';
    const destination = safeBetaReturnPath(new URLSearchParams(window.location.search).get('next'));
    return destination === '/onboarding' || destination.startsWith('/onboarding/') ? '/trade/6' : destination;
  }, []);
  const CurrentIcon = STEP_ICONS[step];

  useEffect(() => {
    if (!hasHydrated) return;
    if (!token) {
      router.replace(`/invite?next=${encodeURIComponent(nextPath)}`);
      return;
    }
    let alreadyComplete = false;
    try { alreadyComplete = hasCompletedFirstRun(token, window.localStorage); } catch { /* Storage may be unavailable; allow the user to continue. */ }
    if (alreadyComplete) {
      window.location.replace(nextPath);
      return;
    }
    let savedStep = 0;
    try { savedStep = readFirstRunStep(token, window.localStorage); } catch { /* Start at the first step when storage is unavailable. */ }
    setStep(savedStep);
    setReady(true);
  }, [hasHydrated, token, router, nextPath]);

  const goToStep = (nextStep: number) => {
    const bounded = Math.max(0, Math.min(LAST_STEP, nextStep));
    setStep(bounded);
    setMessage('');
    if (token) {
      try { saveFirstRunStep(token, bounded, window.localStorage); } catch { /* Progress remains in memory for this visit. */ }
    }
  };

  const finish = async () => {
    if (!token) return;
    setLoading(true);
    setMessage('');
    try {
      await api.completeOnboarding(token, 0);
      await refreshUser();
      try { completeFirstRun(token, window.localStorage); } catch { /* Continue in this tab if browser storage is unavailable. */ }
      window.location.assign(nextPath);
    } catch {
      setMessage('We could not finish setup. Your progress is saved; try again.');
      setLoading(false);
    }
  };

  if (!ready || !token) {
    return <main className="flex min-h-[70svh] items-center justify-center px-4"><p role="status" className="text-sm text-text-muted">Restoring your account…</p></main>;
  }

  return (
    <main className="dot-grid flex min-h-[calc(100svh-5rem)] items-center justify-center px-4 py-8 sm:py-12">
      <div className="w-full max-w-xl animate-fade-in">
        <div className="mb-7 flex justify-center sm:mb-8"><BrandMark size="lg" href={null} /></div>
        <div className="mb-5 flex items-center justify-center gap-2" aria-label={`Step ${step + 1} of ${STEP_TITLES.length}`}>
          {STEP_TITLES.map((title, index) => (
            <span key={title} aria-hidden="true" className={`h-1.5 rounded-full transition-all ${index <= step ? 'w-8 bg-brand' : 'w-4 bg-surface-3'}`} />
          ))}
          <span className="sr-only">Step {step + 1} of {STEP_TITLES.length}: {STEP_TITLES[step]}</span>
        </div>

        <Card className="!rounded-3xl !p-5 text-center sm:!p-8">
          <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl border border-brand/20 bg-brand/[0.08] text-brand">
            <CurrentIcon aria-hidden="true" size={25} />
          </div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-brand">A quick PerpsX guide</p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-white sm:text-3xl">{STEP_TITLES[step]}</h1>

          {step === 0 && <div className="mx-auto mt-5 max-w-md space-y-3 text-sm leading-6 text-text-muted">
            <p>Welcome to PerpsX. Explore perpetual markets and review a trade before deciding whether to place one.</p>
            <p>Your connected wallet identifies your account. You do not need to choose a username to get started.</p>
            <p className="text-xs text-text-dim">This walkthrough does not place an order or move funds.</p>
          </div>}

          {step === 1 && <div className="mx-auto mt-5 max-w-md space-y-4 text-sm leading-6 text-text-muted">
            <p>Start by browsing markets. Before placing an order, review size, leverage, margin, fees, funding and liquidation details in the order ticket.</p>
            <a href="/markets" target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/10 px-4 text-sm font-medium text-white hover:bg-white/[0.05] focus-ring">Browse markets <ArrowRight aria-hidden="true" size={15} /></a>
            <p className="text-xs text-text-dim">Opens in a new tab so you can return to this guide.</p>
          </div>}

          {step === 2 && <div className="mt-5 space-y-4 text-left">
            <p className="text-sm leading-6 text-text-muted">Perpetual trading uses leverage and can result in losing your collateral. Positions can be liquidated, and funding rates affect returns.</p>
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border bg-surface-2 p-3 text-sm leading-5 text-text-muted">
              <input type="checkbox" checked={acknowledged} onChange={(event) => setAcknowledged(event.target.checked)} className="mt-1" />
              <span>I understand the risks in the <a href="/legal/risk" target="_blank" rel="noreferrer" className="text-white underline">Risk Disclosure</a>.</span>
            </label>
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border bg-surface-2 p-3 text-sm leading-5 text-text-muted">
              <input type="checkbox" checked={acceptedTerms} onChange={(event) => setAcceptedTerms(event.target.checked)} className="mt-1" />
              <span>I agree to the <a href="/legal/terms" target="_blank" rel="noreferrer" className="text-white underline">PerpsX Terms</a> and <a href="https://polymarket.com/tos" target="_blank" rel="noreferrer" className="text-white underline">Polymarket Terms of Use</a>, and have read the <a href="/legal/privacy" target="_blank" rel="noreferrer" className="text-white underline">Privacy Policy</a> and <a href="/legal/cookies" target="_blank" rel="noreferrer" className="text-white underline">Cookie &amp; Storage Policy</a>.</span>
            </label>
          </div>}

          {step === 3 && <div className="mx-auto mt-5 max-w-md space-y-3 text-sm leading-6 text-text-muted">
            <p>PerpsX uses your connected wallet for account access. When you choose to trade, the app may ask you to authorize a trading session; review the wallet prompt before signing.</p>
            <p>Funding is optional while you explore. Deposit only when you decide to trade, and verify the asset and network shown in Wallet.</p>
            {user?.proxyWalletAddress && <div className="rounded-xl border border-border bg-surface-2 p-3 text-left"><p className="text-xs text-text-dim">Trading account</p><p className="mt-1 break-all font-mono text-xs text-white">{user.proxyWalletAddress}</p></div>}
          </div>}

          {step === 4 && <div className="mx-auto mt-5 max-w-md space-y-3 text-sm leading-6 text-text-muted">
            <p>You’re ready to explore. No username, deposit or trade is needed to finish this guide.</p>
            <p className="text-xs text-text-dim">You choose whether to connect a trading session, fund your account or submit an order.</p>
          </div>}

          {message && <p role="alert" className="mt-4 rounded-xl border border-amber-300/20 bg-amber-300/[0.05] p-3 text-left text-sm text-amber-100">{message}</p>}

          <div className="mt-8 flex flex-col-reverse gap-3 sm:flex-row">
            {step > 0 ? <Button variant="secondary" className="flex-1 justify-center" onClick={() => goToStep(step - 1)}>Back</Button> : <Button variant="secondary" className="flex-1 justify-center" onClick={() => goToStep(2)}>Skip tips</Button>}
            {step === 1 && <Button variant="secondary" className="flex-1 justify-center" onClick={() => goToStep(2)}>Skip tips</Button>}
            {step < LAST_STEP ? <Button className="flex-1 justify-center" disabled={step === 2 && (!acknowledged || !acceptedTerms)} onClick={() => goToStep(step + 1)}>Continue <ArrowRight aria-hidden="true" size={16} /></Button> : <Button className="flex-1 justify-center" loading={loading} onClick={() => void finish()}>{loading ? 'Finishing…' : 'Start exploring'} <ArrowRight aria-hidden="true" size={16} /></Button>}
          </div>
          <p className="mt-4 text-xs text-text-dim">{step + 1} of {STEP_TITLES.length}</p>
        </Card>
      </div>
    </main>
  );
}
