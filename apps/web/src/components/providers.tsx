'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PrivyProvider } from '@privy-io/react-auth';
import { WagmiProvider, createConfig } from '@privy-io/wagmi';
import { polygon } from 'viem/chains';
import { http } from 'wagmi';
import { WalletAuthSync } from '@/components/wallet-auth-sync';
import { PolymarketSessionSync } from '@/components/polymarket-session-sync';
import { LiquidationWatcher } from '@/components/liquidation-watcher';
import { SessionRenewTimer } from '@/components/session-renew-timer';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
  },
});

const rpc = process.env.NEXT_PUBLIC_RPC_URL ?? 'https://polygon-rpc.com';

export const wagmiConfig = createConfig({
  chains: [polygon],
  transports: {
    [polygon.id]: http(rpc),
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
        supportedChains: [polygon],
      }}
    >
      <QueryClientProvider client={queryClient}>
        <WagmiProvider config={wagmiConfig}>
          <WalletAuthSync />
          <PolymarketSessionSync />
          <SessionRenewTimer />
          <LiquidationWatcher />
          {children}
        </WagmiProvider>
      </QueryClientProvider>
    </PrivyProvider>
  );
}
