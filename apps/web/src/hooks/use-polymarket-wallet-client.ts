'use client';

import { createContext, useContext, useCallback, useEffect, useRef, useState } from 'react';
import { usePrivy, useWallets } from '@privy-io/react-auth';
import { createWalletClient, custom, type WalletClient } from 'viem';
import { polygon } from 'viem/chains';
import { isSessionOpenPending } from '@/lib/polymarket/session';

/** How long to wait for Privy's wallet client before treating it as failed instead of spinning forever. */
const WALLET_CLIENT_TIMEOUT_MS = 8_000;

/** Privy-only wallet client for Polymarket session signing. */
export const WalletClientContext = createContext<ReturnType<typeof useRootWalletClient> | null>(null);

export function usePolymarketWalletClient() {
  const client = useContext(WalletClientContext);
  if (!client) throw new Error('Wallet provider missing');
  return client;
}

export function useRootWalletClient() {
  const { authenticated, ready: privyReady, user } = usePrivy();
  const { wallets, ready: walletsReady } = useWallets();
  const address = user?.wallet?.address as `0x${string}` | undefined;
  const isConnected = authenticated && !!address;

  const [walletClient, setWalletClient] = useState<WalletClient | null>(null);
  const [walletClientAddress, setWalletClientAddress] = useState<string | null>(null);
  const [building, setBuilding] = useState(false);
  const [failed, setFailed] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const walletsRef = useRef(wallets);
  walletsRef.current = wallets;
  const retryWallet = useCallback(() => setRetryNonce((n) => n + 1), []);
  const connectedWallet = wallets.find((w) => w.address.toLowerCase() === address?.toLowerCase());
  const walletNetworkMismatch = !!connectedWallet && connectedWallet.chainId !== `eip155:${polygon.id}`;

  /** Switch only from a visible user action, then reacquire and verify the provider. */
  const ensurePolygonWalletClient = useCallback(async (): Promise<WalletClient> => {
    if (!address) throw new Error('Connect your wallet to continue.');
    const wallet = walletsRef.current.find((w) => w.address.toLowerCase() === address.toLowerCase());
    if (!wallet) throw new Error('Your wallet is still connecting. Try again in a moment.');
    if (wallet.chainId !== `eip155:${polygon.id}`) await wallet.switchChain(polygon.id);
    // Privy documents that switchChain does not update existing provider instances.
    const provider = await wallet.getEthereumProvider();
    const chainId = await provider.request({ method: 'eth_chainId' });
    const chainNumber = typeof chainId === 'string' ? Number.parseInt(chainId, 16) : Number(chainId);
    if (chainNumber !== polygon.id) throw new Error('Switch your wallet to Polygon and try again.');
    const client = createWalletClient({
      account: address,
      chain: polygon,
      transport: custom(provider),
    });
    setWalletClient(client);
    setWalletClientAddress(address.toLowerCase());
    setFailed(false);
    return client;
  }, [address]);

  // Mobile wallet browsers suspend this tab while showing their signing UI.
  // Rebuilding the provider on return can invalidate that in-flight signer,
  // leaving the SDK waiting with no prompt. Reacquire only after an actual
  // provider failure and only when no session operation is unresolved.
  useEffect(() => {
    let lastRefresh = 0;
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || !authenticated || !address || !failed) return;
      if (isSessionOpenPending(address)) return;
      const now = Date.now();
      if (now - lastRefresh < 1_000) return;
      lastRefresh = now;
      retryWallet();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [authenticated, address, failed, retryWallet]);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);

    if (!authenticated || !address) {
      setWalletClient(null);
      setWalletClientAddress(null);
      setBuilding(false);
      return;
    }

    if (!walletsReady) {
      setWalletClient(null);
      setWalletClientAddress(null);
      setBuilding(true);
      const timer = setTimeout(() => {
        if (!cancelled) {
          setBuilding(false);
          setFailed(true);
        }
      }, WALLET_CLIENT_TIMEOUT_MS);
      return () => {
        cancelled = true;
        clearTimeout(timer);
      };
    }

    // Never expose a client created for a previous account while a mobile
    // wallet is reconnecting or changing accounts.
    setWalletClient(null);
    setWalletClientAddress(null);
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
        // Session approval is an off-chain signature. Do not trigger a network
        // switch as a side effect of rendering/auth hydration: mobile wallet
        // browsers often suspend or reject prompts that are not user initiated.
        // The wallet client is bound to Polygon for typed-data domain encoding;
        // funding flows request a chain switch from their explicit action.
        const provider = await wallet.getEthereumProvider();
        if (cancelled) return;
        const client = createWalletClient({
          account: address,
          chain: polygon,
          transport: custom(provider),
        });
        clearTimeout(timer);
        setWalletClient(client);
        setWalletClientAddress(address.toLowerCase());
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
  }, [authenticated, address, walletsReady, retryNonce]);

  const walletReady = walletsReady && !!walletClient && walletClientAddress === address?.toLowerCase();
  const walletLoading = building || (authenticated && !!address && !walletsReady);

  return {
    address,
    isConnected,
    authenticated,
    walletClient: walletReady ? walletClient ?? undefined : undefined,
    walletReady,
    walletLoading,
    /** Wallet is connected but a signer could not be built within the timeout — show a retry, not a spinner. */
    walletFailed: failed,
    retryWallet,
    walletNetworkMismatch,
    ensurePolygonWalletClient,
    privyReady,
    walletsReady,
  };
}
