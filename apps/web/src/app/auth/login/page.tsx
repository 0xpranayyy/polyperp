'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAccount } from 'wagmi';
import { useStore } from '@/lib/store';
import { Card } from '@/components/ui/card';
import { WalletConnectButton } from '@/components/wallet-connect-button';

export default function LoginPage() {
  const router = useRouter();
  const { isConnected } = useAccount();
  const { token, user } = useStore();

  if (token && user) {
    router.push(user.onboardingComplete ? '/' : '/onboarding');
  }

  return (
    <div className="min-h-screen dot-grid flex items-center justify-center p-4">
      <div className="w-full max-w-md animate-fade-in">
        <div className="text-center mb-8">
          <Link href="/" className="inline-flex items-center gap-2 mb-6">
            <div className="w-10 h-10 rounded-full bg-white flex items-center justify-center">
              <span className="text-black font-bold">P</span>
            </div>
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">Connect to trade</h1>
          <p className="text-text-muted text-sm mt-2">
            Polymarket Perps on Polygon mainnet · wallet-only sign-in
          </p>
        </div>

        <Card className="gradient-border">
          <p className="text-sm text-text-muted mb-4 text-center">
            Connect your wallet to open a Polymarket Perps session. No email or password required.
          </p>
          <div className="flex justify-center">
            <WalletConnectButton />
          </div>
          {isConnected && (
            <p className="text-xs text-green text-center mt-3">Opening Polymarket session…</p>
          )}
        </Card>

        <p className="text-center text-xs text-text-dim mt-6">
          Need pUSD? Deposit from the{' '}
          <Link href="/wallet" className="text-text-muted hover:text-white underline">
            Wallet
          </Link>{' '}
          page after connecting (min 10 pUSD).
        </p>
      </div>
    </div>
  );
}
