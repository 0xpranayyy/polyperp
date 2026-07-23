'use client';

import { useEffect, useState } from 'react';
import { useAccount, useWalletClient } from 'wagmi';
import { usePrivy, useWallets } from '@privy-io/react-auth';
import { createWalletClient, custom, type WalletClient } from 'viem';
import { polygon } from 'viem/chains';

/** Wagmi + Privy wallet client for Polymarket session signing */
export function usePolymarketWalletClient() {
  const { address: wagmiAddress, isConnecting } = useAccount();
  const { authenticated, ready: privyReady, user } = usePrivy();
  const { wallets } = useWallets();
  const privyAddress = user?.wallet?.address as `0x${string}` | undefined;
  const address = wagmiAddress ?? privyAddress;
  const isConnected = authenticated && !!address;
  const { data: wagmiClient, isLoading: wagmiClientLoading } = useWalletClient({
    account: address,
  });
  const [privyClient, setPrivyClient] = useState<WalletClient | null>(null);
  const [privyLoading, setPrivyLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function buildPrivyClient() {
      if (wagmiClient || !address || !authenticated) {
        setPrivyClient(null);
        setPrivyLoading(false);
        return;
      }

      const wallet =
        wallets.find((w) => w.address.toLowerCase() === address.toLowerCase())
        ?? wallets[0];

      if (!wallet) {
        setPrivyClient(null);
        setPrivyLoading(false);
        return;
      }

      setPrivyLoading(true);
      try {
        const provider = await wallet.getEthereumProvider();
        const client = createWalletClient({
          account: address,
          chain: polygon,
          transport: custom(provider),
        });
        if (!cancelled) setPrivyClient(client);
      } catch {
        if (!cancelled) setPrivyClient(null);
      } finally {
        if (!cancelled) setPrivyLoading(false);
      }
    }

    void buildPrivyClient();
    return () => { cancelled = true; };
  }, [wagmiClient, address, authenticated, wallets]);

  const walletClient = wagmiClient ?? privyClient ?? undefined;
  const walletReady = !!walletClient;
  const walletLoading = isConnecting || wagmiClientLoading || privyLoading
    || (isConnected && authenticated && !walletClient && privyReady);

  return {
    address,
    isConnected,
    authenticated,
    walletClient,
    walletReady,
    walletLoading,
    privyReady,
  };
}
