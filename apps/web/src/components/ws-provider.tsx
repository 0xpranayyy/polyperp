'use client';

import { useEffect, useState } from 'react';
import type { Market } from '@polyperp/shared';
import { instrumentToMarket } from '@/lib/polymarket/adapters';
import { useStore } from '@/lib/store';
import { useFeedStatus } from '@/lib/feed-status';
import { captureException } from '@/lib/observability';
import { isRateLimited, isRateLimitError, noteRateLimited, rateLimitWaitMs, retryAfterSeconds } from '@/lib/rate-limit';

const BASE_POLL_MS = 8000;
const MAX_POLL_MS = 60000;
const UI_FLUSH_MS = 500;

export function WebSocketProvider({ children }: { children: React.ReactNode }) {
  const mergeMarkets = useStore((s) => s.mergeMarkets);
  const setMarkets = useStore((s) => s.setMarkets);
  const [offline, setOffline] = useState(false);
  const [retrySec, setRetrySec] = useState(0);

  useEffect(() => {
    const ac = new AbortController();
    let pollTimer: ReturnType<typeof setTimeout> | null = null;
    let flushTimer: ReturnType<typeof setTimeout> | null = null;
    let delay = BASE_POLL_MS;
    let usingWs = false;
    let hasMarketSnapshot = false;
    const pending = new Map<string, Market>();
    const feed = useFeedStatus.getState();

    const flushPending = () => {
      flushTimer = null;
      if (pending.size === 0) return;
      const batch = [...pending.values()];
      pending.clear();
      mergeMarkets(batch);
      feed.markUpdated();
    };

    const queueMarkets = (markets: Market[]) => {
      for (const m of markets) pending.set(m.id, m);
      if (!flushTimer) {
        flushTimer = setTimeout(flushPending, UI_FLUSH_MS);
      }
    };

    const ingestTickers = async () => {
      if (isRateLimited()) return false;
      const { getPublicClient } = await import('@/lib/polymarket/session');
      const client = getPublicClient();
      const [tickers, instruments] = await Promise.all([
        client.fetchPerpsTickers(),
        client.fetchPerpsInstruments(),
      ]);
      const instById = new Map(instruments.map((i) => [i.id, i]));
      const next = tickers
        .map((t) => {
          const inst = instById.get(t.instrumentId);
          return inst ? instrumentToMarket(inst, t) : null;
        })
        .filter((m): m is Market => m != null);

      if (next.length === 0) throw new Error('Polymarket returned no supported instruments with tickers');

      const current = useStore.getState().markets;
      if (current.length === 0) {
        setMarkets(next);
        feed.markUpdated();
        hasMarketSnapshot = true;
        return true;
      }
      queueMarkets(next);
      hasMarketSnapshot = true;
      return true;
    };

    const schedulePoll = () => {
      if (ac.signal.aborted || (usingWs && hasMarketSnapshot) || pollTimer) return;
      pollTimer = setTimeout(async () => {
        pollTimer = null;
        try {
          const ingested = await ingestTickers();
          if (!ingested) throw new Error('Market feed retry is rate limited');
          delay = BASE_POLL_MS;
          feed.setMode(usingWs ? 'stream' : 'poll');
          setOffline(false);
          setRetrySec(0);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          const rateLimited = isRateLimitError(err) || /429|rate.?limit/i.test(msg);
          if (rateLimited) noteRateLimited(retryAfterSeconds(err));
          delay = Math.min(MAX_POLL_MS, Math.max(delay, BASE_POLL_MS) * (rateLimited ? 3 : 2));
          setOffline(true);
          feed.setMode('offline');
          setRetrySec(Math.ceil(delay / 1000));
          if (!rateLimited) captureException(err, { source: 'market-poll' });
        }
        schedulePoll();
        }, isRateLimited() ? Math.max(delay, rateLimitWaitMs()) : delay);
    };

    const start = async () => {
      try {
        const { getPublicClient } = await import('@/lib/polymarket/session');
        const client = getPublicClient();
        const handle = await client.subscribe([{ topic: 'perps.tickers' as const }]);
        if (ac.signal.aborted) return;
        usingWs = true;
        try {
          const ingested = await ingestTickers();
          if (!ingested) throw new Error('Initial market snapshot is rate limited');
          feed.setMode('stream');
          setOffline(false);
          setRetrySec(0);
        } catch (err) {
          // A connected socket without its instrument snapshot cannot populate
          // any rows. Keep polling the seed endpoint while the socket remains open.
          feed.setMode('offline');
          setOffline(true);
          setRetrySec(Math.ceil(delay / 1000));
          if (!isRateLimitError(err)) captureException(err, { source: 'market-seed' });
          schedulePoll();
        }

        for await (const event of handle) {
          if (ac.signal.aborted) break;
          const ev = event as {
            topic?: string;
            payload?: {
              instrumentId: number;
              markPrice: string;
              indexPrice: string;
              lastPrice?: string;
              openInterest?: string;
              fundingRate?: string;
              nextFunding?: number;
            };
          };
          if (ev.topic !== 'perps.tickers' || !ev.payload?.instrumentId) continue;
          const p = ev.payload;
          const existing = useStore.getState().markets.find((m) => m.instrumentId === p.instrumentId);
          if (!existing) continue;
          const mark = parseFloat(String(p.markPrice));
          const open = existing.openPrice24h ?? existing.markPrice;
          queueMarkets([{
            ...existing,
            markPrice: mark,
            indexPrice: parseFloat(String(p.indexPrice)),
            perpPrice: parseFloat(String(p.lastPrice ?? p.markPrice)),
            openInterest: p.openInterest != null ? parseFloat(String(p.openInterest)) : existing.openInterest,
            fundingRate: p.fundingRate != null ? parseFloat(String(p.fundingRate)) : existing.fundingRate,
            nextFundingTime: p.nextFunding
              ? new Date(Number(p.nextFunding)).toISOString()
              : existing.nextFundingTime,
            change24h: open > 0 ? ((mark - open) / open) * 100 : existing.change24h,
          }]);
        }
      } catch {
        usingWs = false;
        try {
          const ingested = await ingestTickers();
          if (!ingested) throw new Error('Initial market snapshot is rate limited');
          feed.setMode('poll');
          setOffline(false);
          setRetrySec(0);
        } catch (err) {
          feed.setMode('offline');
          setOffline(true);
          setRetrySec(Math.ceil(delay / 1000));
          if (!isRateLimitError(err)) captureException(err, { source: 'market-seed' });
        }
        schedulePoll();
      }
    };

    let idleHandle: number | null = null;
    let startTimer: ReturnType<typeof setTimeout> | null = null;
    const begin = () => { idleHandle = null; void start(); };
    if ('requestIdleCallback' in window) {
      idleHandle = window.requestIdleCallback(begin, { timeout: 1200 });
    } else {
      startTimer = setTimeout(begin, 150);
    }

    return () => {
      ac.abort();
      if (idleHandle != null && 'cancelIdleCallback' in window) window.cancelIdleCallback(idleHandle);
      if (startTimer) clearTimeout(startTimer);
      if (pollTimer) clearTimeout(pollTimer);
      if (flushTimer) clearTimeout(flushTimer);
      pending.clear();
    };
  }, [mergeMarkets, setMarkets]);

  return (
    <>
      {offline && (
        <div
          role="status"
          aria-live="polite"
          className="text-center text-micro uppercase tracking-wider py-1.5 border-b bg-amber-500/10 border-amber-500/20 text-amber-400"
        >
          Market feed reconnecting · retry in {retrySec}s
        </div>
      )}
      {children}
    </>
  );
}
