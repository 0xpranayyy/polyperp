'use client';

import { useEffect, useState } from 'react';
import { useStore } from '@/lib/store';
import { MarketList } from '@/components/market-list';
import type { AssetClass } from '@polyperp/shared';

export default function MarketsPage() {
  const markets = useStore((s) => s.markets);
  const [tab, setTab] = useState<AssetClass | 'all'>('all');
  const [loaded, setLoaded] = useState(markets.length > 0);

  useEffect(() => {
    if (markets.length > 0) setLoaded(true);
  }, [markets.length]);

  return (
    <div className="max-w-[1200px] mx-auto px-4 py-8">
      <h1 className="text-2xl font-semibold tracking-tight mb-6">Markets</h1>
      <MarketList markets={markets} activeTab={tab} onTabChange={setTab} />
      {!loaded && (
        <p className="text-sm text-text-muted mt-6">Loading…</p>
      )}
    </div>
  );
}
