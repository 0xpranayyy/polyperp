'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useStore } from '@/lib/store';
import { MarketList } from '@/components/market-list';
import type { AssetClass } from '@polyperp/shared';
import { Button } from '@/components/ui/button';

export default function MarketsPage() {
  const { markets, refreshMarkets, token, user } = useStore();
  const [tab, setTab] = useState<AssetClass | 'all'>('all');

  useEffect(() => {
    refreshMarkets();
    const interval = setInterval(refreshMarkets, 3000);
    return () => clearInterval(interval);
  }, [refreshMarkets]);

  return (
    <div className="max-w-[1200px] mx-auto px-4 py-8 animate-fade-in">
      <div className="mb-10">
        <h1 className="text-3xl font-semibold tracking-tight mb-2">
          {token && user ? `Welcome, ${user.displayName}` : 'Markets'}
        </h1>
        <p className="text-text-muted text-sm max-w-lg">
          Trade perpetual futures on crypto, stocks, indices, and commodities — 24/7 with up to 20x leverage.
        </p>
        {!token && (
          <div className="flex gap-3 mt-6">
            <Link href="/auth/login"><Button>Connect Wallet</Button></Link>
          </div>
        )}
      </div>
      <MarketList markets={markets} activeTab={tab} onTabChange={setTab} />
    </div>
  );
}
