'use client';
import { useEffect, useRef, useState } from 'react';
import type { Market } from '@polyperp/shared';
import { useStore } from '@/lib/store';
import { useFeedStatus } from '@/lib/feed-status';
import { observe, type Observation } from './model';

/** Read the existing public feed. No socket, polling, account or trading requests. */
export function useHomeFeed() {
  const points = useRef<Observation[]>([]);
  const [snapshot, setSnapshot] = useState<{
    markets: Market[];
    points: Observation[];
    now: number;
    label: string;
    direction: number;
  }>({ markets: [], points: [], now: 0, label: 'Connecting', direction: 0 });
  useEffect(() => {
    let lastMarket: Market | undefined;
    let displayedMark: number | undefined;
    let observed: Observation | undefined;
    const sample = () => {
      const btc = useStore
        .getState()
        .markets.find((m) => m.symbol === 'BTC-USD');
      if (btc && btc !== lastMarket) {
        lastMarket = btc;
        observed = { time: Date.now(), price: btc.markPrice };
      }
    };
    const unsubscribe = useStore.subscribe(sample);
    const flush = () => {
      if (document.hidden) return;
      sample();
      if (observed) points.current = observe(points.current, observed);
      const now = Date.now(),
        status = useFeedStatus.getState();
      const fresh =
        status.lastUpdate != null && now - status.lastUpdate < 30_000;
      const label = !fresh
        ? status.mode === 'connecting'
          ? 'Connecting'
          : 'Delayed'
        : status.mode === 'stream'
          ? 'Streaming'
          : status.mode === 'poll'
            ? 'Polling'
            : 'Delayed';
      const currentMark = useStore
        .getState()
        .markets.find((m) => m.symbol === 'BTC-USD')?.markPrice;
      const direction =
        displayedMark != null && currentMark != null
          ? Math.sign(currentMark - displayedMark)
          : 0;
      displayedMark = currentMark;
      setSnapshot({
        markets: useStore.getState().markets,
        points: points.current,
        now,
        label,
        direction,
      });
    };
    flush();
    const timer = window.setInterval(flush, 1000);
    return () => {
      unsubscribe();
      window.clearInterval(timer);
    };
  }, []);
  return snapshot;
}
