'use client';

import { Analytics } from '@vercel/analytics/next';
import { getFeatureFlags } from '@/lib/feature-flags';

/**
 * Cookieless page-view analytics (Vercel Web Analytics), only when
 * NEXT_PUBLIC_FF_ANALYTICS is on. Query strings are dropped before sending so
 * referral codes and other parameters never leave the browser.
 */
export function AnalyticsMount() {
  if (!getFeatureFlags().analytics) return null;
  return <Analytics beforeSend={(event) => ({ ...event, url: event.url.split('?')[0] })} />;
}
