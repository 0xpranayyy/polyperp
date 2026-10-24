'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePrivy, useWallets } from '@privy-io/react-auth';
import { createWalletClient, custom, type WalletClient } from 'viem';
import { polygon } from 'viem/chains';

/** How long to wait for Privy's wallet client before treating it as failed instead of spinning forever. */
const WALLET_CLIENT_TIMEOUT_MS = 8_000;

/** Privy-only wallet client for Polymarket session signing. */
export function usePolymarketWalletClient() {
  const { authenticated, ready: privyReady, user } = usePrivy();
  const { wallets } = useWallets();
  const address = user?.wallet?.address as `0x${string}` | undefined;
  const isConnected = authenticated && !!address;

  const [walletClient, setWalletClient] = useState<WalletClient | null>(null);
  const [building, setBuilding] = useState(false);
  const [failed, setFailed] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const walletsRef = useRef(wallets);
  walletsRef.current = wallets;
  const retryWallet = useCallback(() => setRetryNonce((n) => n + 1), []);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);

    if (!authenticated || !address) {
      setWalletClient(null);
      setBuilding(false);
      return;
    }

    setBuilding(true);
    const timer = setTimeout(() => {
      if (!cancelled) {
        setBuilding(false);
        setFailed(true);
      }
    }, WALLET_CLIENT_TIMEOUT_MS);

    (async () => {
      // Wallets can take a beat to populate right after login — poll briefly instead of failing immediately.
      let wallet = walletsRef.current.find((w) => w.address.toLowerCase() === address.toLowerCase());
      const deadline = Date.now() + WALLET_CLIENT_TIMEOUT_MS;
      while (!wallet && !cancelled && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 250));
        wallet = walletsRef.current.find((w) => w.address.toLowerCase() === address.toLowerCase());
      }
      if (cancelled) return;
      if (!wallet) {
        clearTimeout(timer);
        setBuilding(false);
        setFailed(true);
        return;
      }

      try {
        if (wallet.chainId !== `eip155:${polygon.id}`) {
          await wallet.switchChain(polygon.id);
        }
        if (cancelled) return;
        const provider = await wallet.getEthereumProvider();
        if (cancelled) return;
        const client = createWalletClient({
          account: address,
          chain: polygon,
          transport: custom(provider),
        });
        clearTimeout(timer);
        setWalletClient(client);
        setBuilding(false);
        setFailed(false);
      } catch {
        if (cancelled) return;
        clearTimeout(timer);
        setWalletClient(null);
        setBuilding(false);
        setFailed(true);
      }
    })();

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [authenticated, address, retryNonce]);

  const walletReady = !!walletClient;
  const walletLoading = building;

  return {
    address,
    isConnected,
    authenticated,
    walletClient: walletClient ?? undefined,
    walletReady,
    walletLoading,
    /** Wallet is connected but a signer could not be built within the timeout — show a retry, not a spinner. */
    walletFailed: failed,
    retryWallet,
    privyReady,
  };
}
