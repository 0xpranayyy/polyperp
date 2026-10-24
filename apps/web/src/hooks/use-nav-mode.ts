'use client';

import { usePathname } from 'next/navigation';
import { usePrivy } from '@privy-io/react-auth';
import { useStore } from '@/lib/store';
import { isChromeHiddenRoute, isMarketingRoute, resolveNavMode, type NavMode } from '@/lib/app-shell';

export function useNavMode(): NavMode {
  const pathname = usePathname();
  const token = useStore((s) => s.token);
  const sessionSyncing = useStore((s) => s.sessionSyncing);
  const hasHydrated = useStore((s) => s._hasHydrated);
  const { authenticated, ready: privyReady } = usePrivy();

  if (isChromeHiddenRoute(pathname)) return 'hidden';

  if (!hasHydrated) {
    return isMarketingRoute(pathname) ? 'marketing' : 'app';
  }

  return resolveNavMode(pathname, {
    hasSession: Boolean(token),
    privyConnected: privyReady && authenticated,
    sessionSyncing,
  });
}
