'use client';

import { getFeatureFlags, APP_ENV } from '@/lib/feature-flags';

export function StagingBanner() {
  const flags = getFeatureFlags();
  if (!flags.staging && APP_ENV !== 'staging') return null;

  return (
    <div className="bg-amber-500/15 border-b border-amber-500/30 text-amber-300 text-center text-[10px] uppercase tracking-[0.2em] py-1.5">
      Staging · {APP_ENV} — not a production trading environment
    </div>
  );
}
