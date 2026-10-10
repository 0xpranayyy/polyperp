import 'server-only';
import { createPublicClient } from '@polymarket/client';
import type { Market } from '@polyperp/shared';
import { instrumentToMarket } from '@/lib/polymarket/adapters';

const TTL_MS = 60_000;
let cache: { at: number; markets: Promise<Market[]> } | null = null;

/** Public market list for server-rendered pages, cached for a minute per instance. */
export function getPublicMarkets(): Promise<Market[]> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.markets;
  const markets = (async () => {
    const client = createPublicClient();
    const fetchBoth = () => Promise.all([client.fetchPerpsInstruments(), client.fetchPerpsTickers()]);
    // A server's first connections to the public API sometimes reset
    // (ECONNRESET); retry with backoff before giving up.
    let lastError: unknown;
    let result: Awaited<ReturnType<typeof fetchBoth>> | null = null;
    for (const delay of [0, 400, 1200]) {
      if (delay) await new Promise((r) => setTimeout(r, delay));
      try { result = await fetchBoth(); break; } catch (e) { lastError = e; }
    }
    if (!result) throw lastError;
    const [instruments, tickers] = result;
    const byId = new Map(tickers.map((t) => [t.instrumentId, t]));
    return instruments.map((inst) => instrumentToMarket(inst, byId.get(inst.id))).filter((m) => !m.settled);
  })();
  cache = { at: Date.now(), markets };
  markets.catch(() => { cache = null; });
  return markets;
}
