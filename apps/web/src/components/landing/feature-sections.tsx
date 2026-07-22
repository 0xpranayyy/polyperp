'use client';

import Link from 'next/link';
import clsx from 'clsx';
import { ArrowRight } from 'lucide-react';
import type { Market, OrderBook } from '@polyperp/shared';
import { POLYMARKET_API_URL, POLYMARKET_WS_URL } from '@/lib/config';
import { Button } from '@/components/ui/button';
import { Reveal } from './reveal';

const FEATURES = [
  {
    title: 'Central limit order book',
    description:
      'Limit and market orders with GTC, IOC, FOK, and post-only. Price-time priority matching with tick size and min order size enforced per market.',
    visual: 'orderbook' as const,
  },
  {
    title: 'Polymarket Perps API',
    description:
      'Production REST at api.perpetuals.polymarket.com and WebSocket at ws.perpetuals.polymarket.com. Proxy credentials for trading; public endpoints for market data.',
    visual: 'api' as const,
  },
  {
    title: 'Margin, funding, and liquidations',
    description:
      'Cross and isolated margin on Polygon mainnet. Live funding rates from Polymarket. Real positions, fills, and portfolio state.',
    visual: 'vault' as const,
  },
];

function fmtPrice(n: number) {
  return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function OrderbookVisual({ market, orderbook }: { market: Market; orderbook?: OrderBook | null }) {
  const asks = (orderbook?.asks ?? []).slice(0, 4).reverse();
  const bids = (orderbook?.bids ?? []).slice(0, 4);
  const maxSize = Math.max(...asks.map((l) => l.size), ...bids.map((l) => l.size), 1);

  return (
    <div className="glass gradient-border rounded-2xl p-4 sm:p-5 w-full max-w-md mx-auto animate-tilt-hover">
      <div className="flex items-center justify-between mb-4">
        <span className="text-xs text-text-dim">{market.symbol}</span>
        <span className="text-xs tabular-nums">${fmtPrice(market.markPrice)}</span>
      </div>
      {asks.length === 0 && bids.length === 0 ? (
        <p className="text-xs text-text-dim py-8 text-center">No resting orders</p>
      ) : (
        <div className="space-y-0.5">
          {asks.map((level) => (
            <div key={`a-${level.price}`} className="relative h-6 flex items-center justify-between px-2 text-xs tabular-nums">
              <div className="absolute right-0 top-0 bottom-0 bg-red/10 rounded-r" style={{ width: `${(level.size / maxSize) * 100}%` }} />
              <span className="relative text-red">{fmtPrice(level.price)}</span>
              <span className="relative text-text-muted">{level.size.toFixed(3)}</span>
            </div>
          ))}
          <div className="h-px bg-border my-1.5" />
          {bids.map((level) => (
            <div key={`b-${level.price}`} className="relative h-6 flex items-center justify-between px-2 text-xs tabular-nums">
              <div className="absolute right-0 top-0 bottom-0 bg-green/10 rounded-r" style={{ width: `${(level.size / maxSize) * 100}%` }} />
              <span className="relative text-green">{fmtPrice(level.price)}</span>
              <span className="relative text-text-muted">{level.size.toFixed(3)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ApiVisual() {
  const endpoints = [
    `GET ${POLYMARKET_API_URL}/v1/info/instruments`,
    `GET ${POLYMARKET_API_URL}/v1/info/book`,
    `WS  ${POLYMARKET_WS_URL}`,
  ];

  return (
    <div className="glass gradient-border rounded-2xl p-4 sm:p-5 w-full max-w-md mx-auto font-mono text-[10px] sm:text-xs">
      {endpoints.map((line) => (
        <p key={line} className="text-text-muted py-1 border-b border-border/40 last:border-0 break-all">
          {line}
        </p>
      ))}
    </div>
  );
}

function VaultVisual({ insuranceFund, restingOrders }: { insuranceFund: number; restingOrders: number }) {
  return (
    <div className="glass gradient-border rounded-2xl p-5 sm:p-6 w-full max-w-md mx-auto">
      <div className="space-y-4">
        <div className="flex justify-between items-center py-2 border-b border-border/50">
          <span className="text-xs text-text-muted">Insurance fund</span>
          <span className="text-sm font-medium tabular-nums">${insuranceFund.toLocaleString(undefined, { maximumFractionDigits: 0 })}</span>
        </div>
        <div className="flex justify-between items-center py-2 border-b border-border/50">
          <span className="text-xs text-text-muted">Resting orders</span>
          <span className="text-sm font-medium tabular-nums">{restingOrders}</span>
        </div>
        <div className="flex justify-between items-center py-2">
          <span className="text-xs text-text-muted">Collateral asset</span>
          <span className="text-sm font-medium">pUSD</span>
        </div>
      </div>
    </div>
  );
}

export function FeatureSections({
  market,
  orderbook,
  insuranceFund,
  restingOrders,
}: {
  market?: Market;
  orderbook?: OrderBook | null;
  insuranceFund: number;
  restingOrders: number;
}) {
  return (
    <section className="relative">
      {FEATURES.map((feature, i) => {
        const reversed = i % 2 === 1;

        return (
          <div key={feature.title} className="relative border-t border-border/60 overflow-hidden">
            <div className="absolute inset-0 dot-grid opacity-[0.12]" />
            <div className="relative max-w-[1400px] mx-auto px-4 sm:px-6 py-16 sm:py-24 md:py-32">
              <div className="grid lg:grid-cols-2 gap-10 sm:gap-16 lg:gap-20 items-center">
                <Reveal className={clsx(reversed && 'lg:order-2')}>
                  <h2 className="text-2xl sm:text-3xl md:text-4xl font-semibold leading-[1.08] tracking-tight mb-4 sm:mb-6">
                    {feature.title}
                  </h2>
                  <p className="text-text-muted text-base sm:text-lg leading-relaxed max-w-lg">
                    {feature.description}
                  </p>
                  <Link href="/markets" className="inline-block mt-6 sm:mt-8">
                    <Button variant="secondary" className="group">
                      Markets
                      <ArrowRight size={14} className="group-hover:translate-x-0.5 transition-transform" />
                    </Button>
                  </Link>
                </Reveal>

                <Reveal delay={120} className={clsx(reversed && 'lg:order-1')}>
                  {feature.visual === 'orderbook' && market && (
                    <OrderbookVisual market={market} orderbook={orderbook} />
                  )}
                  {feature.visual === 'api' && <ApiVisual />}
                  {feature.visual === 'vault' && (
                    <VaultVisual insuranceFund={insuranceFund} restingOrders={restingOrders} />
                  )}
                </Reveal>
              </div>
            </div>
          </div>
        );
      })}
    </section>
  );
}
