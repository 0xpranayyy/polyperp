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
    // One retry: a cold first request to the public API occasionally fails.
    const [instruments, tickers] = await fetchBoth().catch(() => new Promise<Awaited<ReturnType<typeof fetchBoth>>>((resolve, reject) => setTimeout(() => fetchBoth().then(resolve, reject), 500)));
    const byId = new Map(tickers.map((t) => [t.instrumentId, t]));
    return instruments.map((inst) => instrumentToMarket(inst, byId.get(inst.id))).filter((m) => !m.settled);
  })();
  cache = { at: Date.now(), markets };
  markets.catch(() => { cache = null; });
  return markets;
}
