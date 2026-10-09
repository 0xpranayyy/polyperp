'use client';

import { useEffect, useState } from 'react';
import { useStore } from '@/lib/store';
import { MarketList } from '@/components/market-list';
import { PageHeader } from '@/components/ui';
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
      <PageHeader
        eyebrow="Polymarket Perps"
        title="Markets"
        description="Perpetual futures on crypto, stocks, indices and commodities. Select a market to open it in the terminal."
      />
      <MarketList markets={markets} activeTab={tab} onTabChange={setTab} loading={!loaded} />
    </div>
  );
}
