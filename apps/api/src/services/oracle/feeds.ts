import { SEED_PRICES } from '@polyperp/shared';

const BINANCE_SYMBOL: Record<string, string> = {
  'btc-perp': 'BTCUSDT',
  'eth-perp': 'ETHUSDT',
  'sol-perp': 'SOLUSDT',
};

let cache: { prices: Map<string, number>; fetchedAt: number } = {
  prices: new Map(),
  fetchedAt: 0,
};

async function fetchBinancePrices(): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  await Promise.all(
    Object.entries(BINANCE_SYMBOL).map(async ([marketId, symbol]) => {
      try {
        const res = await fetch(`https://api.binance.com/api/v3/ticker/price?symbol=${symbol}`, {
          signal: AbortSignal.timeout(4000),
        });
        if (!res.ok) return;
        const data = (await res.json()) as { price: string };
        out.set(marketId, parseFloat(data.price));
      } catch {
        /* use fallback */
      }
    }),
  );
  return out;
}

export async function fetchExternalIndexPrices(marketIds: string[]): Promise<Map<string, number>> {
  const now = Date.now();
  if (now - cache.fetchedAt < 3000 && cache.prices.size > 0) return cache.prices;

  const binance = await fetchBinancePrices();
  const merged = new Map<string, number>();

  for (const id of marketIds) {
    if (binance.has(id)) {
      merged.set(id, binance.get(id)!);
    } else {
      merged.set(id, SEED_PRICES[id] ?? 0);
    }
  }

  cache = { prices: merged, fetchedAt: now };
  return merged;
}
