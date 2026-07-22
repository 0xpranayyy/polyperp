'use client';

import { useEffect } from 'react';
import type { Trade } from '@polyperp/shared';
import { useStore } from '@/lib/store';
import { getPublicClient } from '@/lib/polymarket/session';
import { captureException } from '@/lib/observability';

const REST_FALLBACK_MS = 30_000;

function wsBookToOrderBook(
  marketId: string,
  sequence: number,
  timestamp: number,
  bids: { price: string; quantity: string }[],
  asks: { price: string; quantity: string }[],
) {
  return {
    marketId,
    bids: bids.map((l) => ({
      price: parseFloat(String(l.price)),
      size: parseFloat(String(l.quantity)),
      orderCount: 1,
    })),
    asks: asks.map((l) => ({
      price: parseFloat(String(l.price)),
      size: parseFloat(String(l.quantity)),
      orderCount: 1,
    })),
    timestamp: new Date(Number(timestamp)).toISOString(),
    sequence,
  };
}

/** Live CLOB book + public trades via Polymarket WebSocket. */
export function MarketDepthProvider({ children }: { children: React.ReactNode }) {
  const selectedMarket = useStore((s) => s.selectedMarket);
  const setDepthFeedLive = useStore((s) => s.setDepthFeedLive);

  useEffect(() => {
    const instrumentId = selectedMarket?.instrumentId;
    const marketId = selectedMarket?.id;
    if (!instrumentId || !marketId) {
      setDepthFeedLive(false);
      return;
    }

    const ac = new AbortController();
    let restTimer: ReturnType<typeof setInterval> | null = null;
    let subHandle: { close: () => Promise<void> } | null = null;

    const applyBook = (book: ReturnType<typeof wsBookToOrderBook>) => {
      const prev = useStore.getState().orderBook;
      if (prev && book.sequence <= prev.sequence) return;
      useStore.getState().setOrderBook(book);
    };

    const seedRest = async () => {
      try {
        await useStore.getState().refreshMarketDepth(marketId);
      } catch { /* */ }
    };

    const start = async () => {
      try {
        const client = getPublicClient();
        const handle = await client.subscribe([
          { topic: 'perps.book' as const, instrumentId },
          { topic: 'perps.trades' as const, instrumentId },
        ]);
        if (ac.signal.aborted) {
          await handle.close();
          return;
        }

        subHandle = handle;
        setDepthFeedLive(true);
        await seedRest();

        for await (const event of handle) {
          if (ac.signal.aborted) break;
          const ev = event as {
            topic?: string;
            sequence?: number;
            timestamp?: number;
            ts?: number;
            sq?: number;
            payload?: {
              instrumentId?: number;
              bids?: { price: string; quantity: string }[];
              asks?: { price: string; quantity: string }[];
              price?: string;
              quantity?: string;
              tradeId?: number | string;
            };
            data?: {
              bids?: { price: string; quantity: string }[];
              asks?: { price: string; quantity: string }[];
            };
          };

          if (ev.topic === 'perps.book') {
            const bids = ev.payload?.bids ?? ev.data?.bids ?? [];
            const asks = ev.payload?.asks ?? ev.data?.asks ?? [];
            const seq = ev.sequence ?? ev.sq ?? 0;
            const ts = ev.timestamp ?? ev.ts ?? Date.now();
            applyBook(wsBookToOrderBook(marketId, seq, ts, bids, asks));
            continue;
          }

          if (ev.topic === 'perps.trades') {
            const batch = Array.isArray(ev.payload)
              ? ev.payload
              : ev.payload
                ? [ev.payload]
                : [];
            for (const p of batch) {
              const ts = p.timestamp ?? ev.timestamp ?? ev.ts ?? Date.now();
              const trade: Trade = {
                id: String(p.tradeId ?? `${marketId}-${ts}`),
                marketId,
                buyOrderId: '',
                sellOrderId: '',
                buyUserId: '',
                sellUserId: '',
                price: parseFloat(String(p.price ?? '0')),
                size: parseFloat(String(p.quantity ?? '0')),
                sequence: ev.sequence ?? ev.sq ?? 0,
                timestamp: new Date(Number(ts)).toISOString(),
              };
              useStore.getState().addTrade(trade);
            }
          }
        }
      } catch (err) {
        if (!ac.signal.aborted) {
          captureException(err, { source: 'market-depth-ws', marketId });
        }
        setDepthFeedLive(false);
        await seedRest();
        restTimer = setInterval(() => { void seedRest(); }, REST_FALLBACK_MS);
      }
    };

    void start();

    return () => {
      ac.abort();
      setDepthFeedLive(false);
      if (restTimer) clearInterval(restTimer);
      void subHandle?.close();
    };
  }, [selectedMarket?.id, selectedMarket?.instrumentId, setDepthFeedLive]);

  return <>{children}</>;
}
