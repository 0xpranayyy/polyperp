'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import clsx from 'clsx';
import { Shield, TrendingUp, Wallet, CheckCircle2, ArrowRight } from 'lucide-react';
import { useStore } from '@/lib/store';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

const STEPS = [
  { id: 'welcome', title: 'Welcome to PerpsX', icon: TrendingUp },
  { id: 'risk', title: 'Understand the risks', icon: Shield },
  { id: 'wallet', title: 'Your trading wallet', icon: Wallet },
  { id: 'done', title: 'You\'re all set', icon: CheckCircle2 },
];

export default function OnboardingPage() {
  const router = useRouter();
  const { token, user, refreshUser } = useStore();
  const [step, setStep] = useState(0);
  const [acknowledged, setAcknowledged] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!token) router.push('/auth/signup');
  }, [token, router]);

  if (!token) return null;

  const current = STEPS[step];
  const Icon = current.icon;

  const finish = async () => {
    setLoading(true);
    await api.completeOnboarding(token, 0);
    await refreshUser();
    router.push('/');
  };

  return (
    <div className="min-h-screen dot-grid flex items-center justify-center p-4">
      <div className="w-full max-w-lg animate-fade-in">
        <div className="flex gap-2 mb-8 justify-center">
          {STEPS.map((_, i) => (
            <div key={i} className={clsx('h-1 rounded-full transition-all duration-300', i <= step ? 'w-8 bg-white' : 'w-4 bg-surface-3')} />
          ))}
        </div>

        <Card className="gradient-border text-center">
          <div className="w-16 h-16 rounded-2xl bg-surface-3 border border-border flex items-center justify-center mx-auto mb-6">
            <Icon size={28} className="text-white" />
          </div>

          <h1 className="text-2xl font-semibold mb-2">{current.title}</h1>

          {step === 0 && (
            <div className="space-y-4 text-left mt-6">
              <p className="text-text-muted text-sm">Trade perpetual futures on crypto, stocks, indices, and commodities — 24/7 with up to 20x leverage.</p>
              <div className="grid grid-cols-3 gap-3">
                {['Crypto', 'Stocks', 'Commodities'].map((l) => (
                  <div key={l} className="py-3 rounded-xl bg-surface-2 border border-border text-sm font-medium">{l}</div>
                ))}
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4 text-left mt-6">
              <p className="text-text-muted text-sm">Leveraged trading carries significant risk. You can lose more than your initial deposit.</p>
              <ul className="space-y-2 text-sm text-text-muted">
                <li className="flex gap-2"><span className="text-red">•</span> Positions can be liquidated if margin falls below maintenance</li>
                <li className="flex gap-2"><span className="text-red">•</span> Funding rates can erode profits over time</li>
                <li className="flex gap-2"><span className="text-red">•</span> Past performance does not guarantee future results</li>
              </ul>
              <label className="flex items-start gap-3 p-3 rounded-xl bg-surface-2 border border-border cursor-pointer">
                <input type="checkbox" checked={acknowledged} onChange={(e) => setAcknowledged(e.target.checked)} className="mt-0.5" />
                <span className="text-sm">I understand the risks of leveraged trading</span>
              </label>
              <label className="flex items-start gap-3 p-3 rounded-xl bg-surface-2 border border-border cursor-pointer">
                <input type="checkbox" checked={acceptedTerms} onChange={(e) => setAcceptedTerms(e.target.checked)} className="mt-0.5" />
                <span className="text-sm">
                  I agree to the{' '}
                  <a href="/legal/terms" target="_blank" rel="noreferrer" className="text-white underline">Terms</a>
                  {' '}and{' '}
                  <a href="/legal/privacy" target="_blank" rel="noreferrer" className="text-white underline">Privacy Policy</a>
                </span>
              </label>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4 text-left mt-6">
              <p className="text-text-muted text-sm">
                Trade real Polymarket Perps on Polygon mainnet. Deposit at least 10 pUSD to fund your account.
              </p>
              {user?.proxyWalletAddress && (
                <div className="p-4 rounded-xl bg-surface-2 border border-border font-mono text-xs break-all">
                  <p className="text-text-dim mb-1">Trading address</p>
                  <p>{user.proxyWalletAddress}</p>
                </div>
              )}
              <p className="text-xs text-text-dim">
                PerpsX does not run KYC. Eligibility is your responsibility and may be limited by Polymarket or your jurisdiction.
                Deposits settle on Polygon (chainId 137). Minimum 10 pUSD.
              </p>
            </div>
          )}

          {step === 3 && (
            <div className="mt-6 space-y-4">
              <p className="text-text-muted text-sm">Your account is ready. Start with BTC-PERP or explore all markets.</p>
              <div className="p-4 rounded-xl bg-green-dim border border-green/20">
                <p className="text-green text-sm font-medium">Ready to trade</p>
                <p className="text-xs text-text-muted mt-1">Deposit pUSD on the Wallet page to get started</p>
              </div>
            </div>
          )}

          <div className="flex gap-3 mt-8">
            {step > 0 && step < 3 && (
              <Button variant="secondary" className="flex-1" onClick={() => setStep(step - 1)}>Back</Button>
            )}
            {step < 3 ? (
              <Button
                className="flex-1"
                disabled={step === 1 && (!acknowledged || !acceptedTerms)}
                onClick={() => setStep(step + 1)}
              >
                Continue <ArrowRight size={16} />
              </Button>
            ) : (
              <Button className="flex-1" disabled={loading} onClick={finish}>
                {loading ? 'Setting up...' : 'Start trading'}
              </Button>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
