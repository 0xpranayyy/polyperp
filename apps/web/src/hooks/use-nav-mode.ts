'use client';

import { usePathname } from 'next/navigation';
import { useStore } from '@/lib/store';
import { isAuthRoute, isMarketingRoute, resolveNavMode, type NavMode } from '@/lib/app-shell';

export function useNavMode(): NavMode {
  const pathname = usePathname();
  const token = useStore((s) => s.token);
  const hasHydrated = useStore((s) => s._hasHydrated);

  if (!hasHydrated) {
    if (isAuthRoute(pathname)) return 'hidden';
    return 'marketing';
  }

  return resolveNavMode(pathname, Boolean(token));
}
