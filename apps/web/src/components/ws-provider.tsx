'use client';

import { useEffect, useState } from 'react';
import { getPublicClient } from '@/lib/polymarket/session';
import { instrumentToMarket } from '@/lib/polymarket/adapters';
import { useStore } from '@/lib/store';
import { captureException } from '@/lib/observability';
import clsx from 'clsx';

type FeedMode = 'ws' | 'poll' | 'offline';

const BASE_POLL_MS = 3000;
const MAX_POLL_MS = 30000;

export function WebSocketProvider({ children }: { children: React.ReactNode }) {
  const updateMarket = useStore((s) => s.updateMarket);
  const [mode, setMode] = useState<FeedMode>('poll');
  const [backoffMs, setBackoffMs] = useState(BASE_POLL_MS);

  useEffect(() => {
    const ac = new AbortController();
    let pollTimer: ReturnType<typeof setTimeout> | null = null;
    let delay = BASE_POLL_MS;
    let usingWs = false;

    const ingestTickers = async () => {
      const client = getPublicClient();
      const [tickers, instruments] = await Promise.all([
        client.fetchPerpsTickers(),
        client.fetchPerpsInstruments(),
      ]);
      const instById = new Map(instruments.map((i) => [i.id, i]));
      const known = useStore.getState().markets;
      for (const t of tickers) {
        const inst = instById.get(t.instrumentId);
        if (!inst) continue;
        const market = instrumentToMarket(inst, t);
        if (known.length === 0 || known.some((m) => m.id === market.id)) {
          updateMarket(market);
        }
      }
    };

    const schedulePoll = () => {
      if (ac.signal.aborted || usingWs) return;
      pollTimer = setTimeout(async () => {
        try {
          await ingestTickers();
          delay = BASE_POLL_MS;
          setBackoffMs(BASE_POLL_MS);
          setMode('poll');
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          const rateLimited = /429|rate.?limit/i.test(msg);
          delay = Math.min(MAX_POLL_MS, Math.max(delay, BASE_POLL_MS) * (rateLimited ? 3 : 2));
          setBackoffMs(delay);
          setMode('offline');
          if (!rateLimited) captureException(err, { source: 'market-poll' });
        }
        schedulePoll();
      }, delay);
    };

    const start = async () => {
      try {
        const client = getPublicClient();
        const handle = await client.subscribe([{ topic: 'perps.tickers' as const }]);
        if (ac.signal.aborted) return;
        usingWs = true;
        setMode('ws');
        // Seed once via REST
        try { await ingestTickers(); } catch { /* */ }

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
          updateMarket({
            ...existing,
            markPrice: parseFloat(String(p.markPrice)),
            indexPrice: parseFloat(String(p.indexPrice)),
            perpPrice: parseFloat(String(p.lastPrice ?? p.markPrice)),
            openInterest: p.openInterest != null ? parseFloat(String(p.openInterest)) : existing.openInterest,
            fundingRate: p.fundingRate != null ? parseFloat(String(p.fundingRate)) : existing.fundingRate,
            nextFundingTime: p.nextFunding
              ? new Date(Number(p.nextFunding)).toISOString()
              : existing.nextFundingTime,
          });
        }
      } catch {
        usingWs = false;
        setMode('poll');
        try { await ingestTickers(); } catch { /* */ }
        schedulePoll();
      }
    };

    void start();

    return () => {
      ac.abort();
      if (pollTimer) clearTimeout(pollTimer);
    };
  }, [updateMarket]);

  return (
    <>
      {(mode === 'offline' || (mode === 'poll' && backoffMs > BASE_POLL_MS)) && (
        <div
          className={clsx(
            'text-center text-[10px] uppercase tracking-wider py-1.5 border-b',
            mode === 'offline'
              ? 'bg-amber-500/10 border-amber-500/20 text-amber-400'
              : 'bg-surface-2 border-border text-text-dim',
          )}
        >
          {mode === 'offline'
            ? `Market feed reconnecting · retry in ${(backoffMs / 1000).toFixed(0)}s`
            : `Polling backed off · ${(backoffMs / 1000).toFixed(0)}s`}
        </div>
      )}
      {children}
    </>
  );
}
