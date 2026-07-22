'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import clsx from 'clsx';
import { useStore } from '@/lib/store';
import { api } from '@/lib/api';
import { resolveMarketFromRoute } from '@/lib/polymarket/adapters';
import { PriceChart } from '@/components/price-chart';
import { OrderBookPanel, TradesPanel } from '@/components/orderbook';
import { TradePanel } from '@/components/trade-panel';
import { OpenOrdersPanel } from '@/components/open-orders';
import { FillsPanel } from '@/components/fills-panel';
import { PositionsTable } from '@/components/positions-table';
import { Card, Stat } from '@/components/ui/card';
import type { Candle } from '@polyperp/shared';

export default function TradePage() {
  const params = useParams();
  const router = useRouter();
  const marketId = params.id as string;
  const {
    markets,
    selectedMarket,
    orderBook,
    recentTrades,
    recentFills,
    positions,
    selectMarket,
    refreshMarkets,
    refreshPositions,
    refreshFills,
    token,
  } = useStore();
  const [candles, setCandles] = useState<Candle[]>([]);
  const [bottomPanel, setBottomPanel] = useState<'orders' | 'positions' | 'fills'>('positions');
  const [sidePanel, setSidePanel] = useState<'book' | 'trades'>('book');

  const market = selectedMarket ?? resolveMarketFromRoute(markets, marketId);
  const marketPositions = positions.filter((p) => p.marketId === (market?.id ?? marketId));

  useEffect(() => { refreshMarkets(); }, [refreshMarkets]);
  useEffect(() => {
    const m = resolveMarketFromRoute(markets, marketId);
    if (m && m.id !== marketId) {
      router.replace(`/trade/${m.id}`);
      return;
    }
    if (m) selectMarket(m);
  }, [marketId, markets, selectMarket, router]);
  useEffect(() => {
    const m = resolveMarketFromRoute(markets, marketId);
    if (m) api.getCandles(m.id).then(setCandles);
  }, [marketId, markets]);
  useEffect(() => {
    if (!token) return;
    refreshPositions();
    refreshFills();
    const interval = setInterval(() => {
      refreshPositions();
      refreshFills();
    }, 3000);
    return () => clearInterval(interval);
  }, [token, refreshPositions, refreshFills]);

  if (!market) {
    return <div className="flex items-center justify-center min-h-[60vh] text-text-muted">Loading market...</div>;
  }

  return (
    <div className="max-w-[1600px] mx-auto px-3 sm:px-4 py-3 sm:py-4">
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-3 sm:gap-6 mb-4">
        <div>
          <h1 className="text-lg sm:text-xl font-semibold">{market.symbol}</h1>
          <p className="text-xs text-text-muted">{market.name}</p>
        </div>
        <div className="grid grid-cols-3 sm:flex sm:flex-wrap gap-3 sm:gap-6 text-sm">
          <Stat label="Mark" value={`$${market.markPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}`} />
          <Stat label="24h" value={`${market.change24h >= 0 ? '+' : ''}${market.change24h.toFixed(2)}%`} positive={market.change24h >= 0} />
          <Stat label="Funding" value={`${(market.fundingRate * 100).toFixed(4)}%`} positive={market.fundingRate < 0} />
          <Stat label="Index" value={`$${market.indexPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}`} />
          <Stat label="OI" value={`$${(market.openInterest / 1e6).toFixed(1)}M`} />
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 sm:gap-4">
        <Card className="xl:col-span-7 overflow-hidden order-1" padding={false}>
          <PriceChart candles={candles} symbol={market.symbol} />
        </Card>

        <Card className="xl:col-span-2 h-[320px] sm:h-[420px] flex flex-col order-3 xl:order-2" padding={false}>
          <div className="flex border-b border-border">
            {(['book', 'trades'] as const).map((p) => (
              <button key={p} onClick={() => setSidePanel(p)} className={clsx('flex-1 py-2.5 text-xs font-medium transition-colors', sidePanel === p ? 'text-white border-b-2 border-white' : 'text-text-muted')}>
                {p === 'book' ? 'Book' : 'Trades'}
              </button>
            ))}
          </div>
          {sidePanel === 'book' ? <OrderBookPanel book={orderBook} /> : <TradesPanel trades={recentTrades} />}
        </Card>

        <div className="xl:col-span-3 order-2 xl:order-3">
          <TradePanel market={market} />
        </div>
      </div>

      <Card className="mt-3 sm:mt-4" padding={false}>
        <div className="flex border-b border-border overflow-x-auto">
          {(['positions', 'orders', 'fills'] as const).map((p) => (
            <button key={p} onClick={() => setBottomPanel(p)} className={clsx('px-4 py-2.5 text-xs font-medium transition-colors capitalize whitespace-nowrap', bottomPanel === p ? 'text-white border-b-2 border-white' : 'text-text-muted')}>
              {p === 'positions' ? `Positions (${marketPositions.length})` : p === 'orders' ? 'Orders' : `Fills (${recentFills.length})`}
            </button>
          ))}
        </div>
        {bottomPanel === 'positions' && <PositionsTable positions={marketPositions} />}
        {bottomPanel === 'orders' && <OpenOrdersPanel marketId={marketId} />}
        {bottomPanel === 'fills' && <FillsPanel fills={recentFills.filter((f) => f.marketId === marketId)} />}
      </Card>
    </div>
  );
}
