'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { trackPageView } from '@/lib/activity-client';

/** Counts one anonymous page view per route change for the team dashboard. */
export function PageViewTracker() {
  const pathname = usePathname();
  useEffect(() => {
    if (pathname?.startsWith('/admin')) return;
    trackPageView();
  }, [pathname]);
  return null;
}
