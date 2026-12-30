'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PrivyProvider } from '@privy-io/react-auth';
import dynamic from 'next/dynamic';
import { FundingContext, useFundingDeps, useFundingOperations, usePolymarketWallet } from '@/hooks/use-funding';
import { useEffect } from 'react';
import { polygon } from 'viem/chains';
import { EVM_CHAINS } from '@/lib/bridge/evm';
import { usePrivy } from '@privy-io/react-auth';
import { PriceAlertWatcher } from '@/components/price-alert-watcher';
import { OpsBanner } from '@/components/ops-banner';
import { AnalyticsMount } from '@/components/analytics';
import { WalletClientContext, useRootWalletClient } from '@/hooks/use-polymarket-wallet-client';
import { TradingSessionContext, useRootTradingSession } from '@/hooks/use-trading-session';
import { WalletAuthSync } from '@/components/wallet-auth-sync';
import { getFeatureFlags } from '@/lib/feature-flags';
import { PageViewTracker } from '@/components/page-view-tracker';
import { captureReferral } from '@/lib/rewards-client';

const rewardsOn = getFeatureFlags().rewards;
const PolymarketSessionSync = dynamic(() => import('@/components/polymarket-session-sync').then((m) => m.PolymarketSessionSync), { ssr: false });
const LiquidationWatcher = dynamic(() => import('@/components/liquidation-watcher').then((m) => m.LiquidationWatcher), { ssr: false });
const AutoCancelGuard = dynamic(() => import('@/components/auto-cancel-guard').then((m) => m.AutoCancelGuard), { ssr: false });
const WalletSetupPrompt = dynamic(() => import('@/components/wallet-setup-prompt').then((m) => m.WalletSetupPrompt), { ssr: false });
const CloudSyncRunner = dynamic(() => import('@/components/cloud-sync-runner').then((m) => m.CloudSyncRunner), { ssr: false });
const AffiliateSync = dynamic(() => import('@/components/affiliate-sync').then((m) => m.AffiliateSync), { ssr: false });
const RewardsSync = dynamic(() => import('@/components/rewards-sync').then((m) => m.RewardsSync), { ssr: false });

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
  },
});

export function Web3Providers({ children }: { children: React.ReactNode }) {
  const appId = process.env.NEXT_PUBLIC_PRIVY_APP_ID;
  if (!appId) {
    console.warn('NEXT_PUBLIC_PRIVY_APP_ID is not set');
  }

  return (
    <PrivyProvider
      appId={appId ?? 'missing-privy-app-id'}
      config={{
        loginMethods: ['wallet'],
        appearance: {
          theme: 'dark',
          accentColor: '#ffffff',
        },
        embeddedWallets: {
          ethereum: { createOnLogin: 'users-without-wallets' },
        },
        defaultChain: polygon,
        // Polygon stays the default (the Perps session signs there). The other
        // EVM networks the Polymarket bridge accepts are listed so the wallet
        // can switch to them for connected-wallet deposits.
        supportedChains: EVM_CHAINS,
      }}
    >
      <QueryClientProvider client={queryClient}>
        <WalletSessionRoot>
          <WalletAuthSync />
          <ReferralCapture />
          <AuthenticatedWalletServices />
          <PriceAlertWatcher />
          <OpsBanner />
          <AnalyticsMount />
          <PageViewTracker />
          <FundingRoot>{children}</FundingRoot>
        </WalletSessionRoot>
      </QueryClientProvider>
    </PrivyProvider>
  );
}

function WalletSessionRoot({ children }: { children: React.ReactNode }) {
  const client = useRootWalletClient();
  return <WalletClientContext.Provider value={client}><TradingSessionRoot>{children}</TradingSessionRoot></WalletClientContext.Provider>;
}

function TradingSessionRoot({ children }: { children: React.ReactNode }) {
  const session = useRootTradingSession();
  return <TradingSessionContext.Provider value={session}>{children}</TradingSessionContext.Provider>;
}

function FundingRoot({ children }: { children: React.ReactNode }) {
  const { authenticated, ready } = usePrivy();
  const wallet = usePolymarketWallet();
  const deps = useFundingDeps();
  const state = useFundingOperations(ready && authenticated ? wallet : null, deps);
  return <FundingContext.Provider value={state}>{children}</FundingContext.Provider>;
}

function ReferralCapture() {
  useEffect(() => { captureReferral(window.location.search); }, []);
  return null;
}

/** Account automation is split out of anonymous routes and loads after sign-in. */
function AuthenticatedWalletServices() {
  const { authenticated, ready } = usePrivy();
  if (!ready || !authenticated) return null;
  return (
    <>
      <PolymarketSessionSync />
      <LiquidationWatcher />
      <AutoCancelGuard />
      <WalletSetupPrompt />
      <CloudSyncRunner />
      <AffiliateSync />
      {rewardsOn && <RewardsSync />}
    </>
  );
}
