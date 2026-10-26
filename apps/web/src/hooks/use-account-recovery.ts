'use client';

import { useCallback } from 'react';
import { usePrivy, useWallets } from '@privy-io/react-auth';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { usePolymarketWalletClient } from '@/hooks/use-polymarket-wallet-client';
import { useStore } from '@/lib/store';
import { useRewardsStore } from '@/lib/rewards-client';
import { pushToast } from '@/lib/toast-store';

function withWalletActionTimeout<T>(operation: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error('Wallet action timed out'));
    }, timeoutMs);
    operation.then((value) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(value);
    }, (error: unknown) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      reject(error);
    });
  });
}

/** Explicit account recovery actions. Logging out never claims to revoke a Perps key. */
export function useAccountRecovery() {
  const { authenticated, user, logout: privyLogout, login } = usePrivy();
  const { wallets } = useWallets();
  const { address, retryWallet } = usePolymarketWalletClient();
  const queryClient = useQueryClient();
  const router = useRouter();

  const clearPerpsXSession = useCallback(() => {
    useStore.getState().setAuthSyncPausedFor(user?.id ?? null);
    useStore.getState().logout();
    useRewardsStore.getState().reset();
    void queryClient.cancelQueries();
    queryClient.clear();
    void fetch('/api/beta/session', {
      method: 'DELETE',
      credentials: 'same-origin',
      signal: AbortSignal.timeout(5_000),
    }).catch(() => {});
  }, [queryClient, user?.id]);

  const logoutOfPerpsX = useCallback(async () => {
    clearPerpsXSession();
    try {
      if (authenticated) {
        await withWalletActionTimeout(privyLogout(), 5_000);
      }
    } catch {
      // The app session is already cleared and auth sync is paused for this identity.
      pushToast('PerpsX signed out locally, but wallet sign-in could not be cleared. Retry sign-out or disconnect the wallet.', 'error');
    } finally {
      router.replace('/');
    }
  }, [authenticated, clearPerpsXSession, privyLogout, router]);

  const disconnectWallet = useCallback(async () => {
    const wallet = wallets.find((item) => item.address.toLowerCase() === address?.toLowerCase());
    try {
      // Privy documents this method as experimental; some external wallet apps
      // cannot be disconnected programmatically. Always clear PerpsX/Privy state.
      wallet?.disconnect();
    } catch {
      // Continue with local and Privy logout even if provider disconnect fails.
    }
    await logoutOfPerpsX();
    pushToast('PerpsX disconnected. Some wallet apps may remain connected in their own settings.', 'info');
  }, [address, logoutOfPerpsX, wallets]);

  const switchWallet = useCallback(async () => {
    clearPerpsXSession();
    try {
      if (authenticated) await withWalletActionTimeout(privyLogout(), 5_000);
      useStore.getState().setAuthSyncPausedFor(null);
      await login();
    } catch {
      pushToast('Could not start wallet switching. Retry the connection from the account menu.', 'error');
      router.replace('/');
    }
  }, [authenticated, clearPerpsXSession, login, privyLogout, router]);

  const retryWalletConnection = useCallback(() => {
    useStore.getState().setAuthSyncPausedFor(null);
    retryWallet();
  }, [retryWallet]);

  return { authenticated, address, logoutOfPerpsX, disconnectWallet, switchWallet, retryWalletConnection };
}
