'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PrivyProvider } from '@privy-io/react-auth';
import { polygon } from 'viem/chains';
import { EVM_CHAINS } from '@/lib/bridge/evm';
import { AutoCancelGuard } from '@/components/auto-cancel-guard';
import { WalletSetupPrompt } from '@/components/wallet-setup-prompt';
import { BuilderFeePrompt } from '@/components/builder-fee-prompt';
import { PriceAlertWatcher } from '@/components/price-alert-watcher';
import { CloudSyncRunner } from '@/components/cloud-sync-runner';
import { OpsBanner } from '@/components/ops-banner';
import { AnalyticsMount } from '@/components/analytics';
import { WalletAuthSync } from '@/components/wallet-auth-sync';
import { PolymarketSessionSync } from '@/components/polymarket-session-sync';
import { LiquidationWatcher } from '@/components/liquidation-watcher';
import { SessionRenewTimer } from '@/components/session-renew-timer';
import { RewardsSync } from '@/components/rewards-sync';
import { getFeatureFlags } from '@/lib/feature-flags';
import { PageViewTracker } from '@/components/page-view-tracker';

const rewardsOn = getFeatureFlags().rewards;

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
          createOnLogin: 'users-without-wallets',
        },
        defaultChain: polygon,
        // Polygon stays the default (the Perps session signs there). The other
        // EVM networks the Polymarket bridge accepts are listed so the wallet
        // can switch to them for connected-wallet deposits.
        supportedChains: EVM_CHAINS,
      }}
    >
      <QueryClientProvider client={queryClient}>
        <WalletAuthSync />
        <PolymarketSessionSync />
        <SessionRenewTimer />
        <LiquidationWatcher />
        <AutoCancelGuard />
        <WalletSetupPrompt />
        <BuilderFeePrompt />
        <PriceAlertWatcher />
        <CloudSyncRunner />
        <OpsBanner />
        <AnalyticsMount />
        <PageViewTracker />
        {rewardsOn && <RewardsSync />}
        {children}
      </QueryClientProvider>
    </PrivyProvider>
  );
}
