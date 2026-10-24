import 'server-only';
import { createPublicClient } from '@polymarket/client';
import type { AssetClass } from '@polyperp/shared';
import { verifyAgainstTape, type PublicTrade, type TapeFetcher, type TradeVerifier } from './verify';

const MAX_PAGES_PER_WINDOW = 5;
const INSTRUMENT_TTL_MS = 10 * 60 * 1000;

let client: ReturnType<typeof createPublicClient> | null = null;
let instrumentClasses: { at: number; map: Map<number, AssetClass> } | null = null;

function getClient() {
  if (!client) client = createPublicClient();
  return client;
}

function mapCategory(c: string): AssetClass {
  if (c === 'crypto') return 'crypto';
  if (c === 'equity' || c === 'equities') return 'equity';
  if (c === 'index' || c === 'indices') return 'index';
  return 'commodity';
}

const fetchTape: TapeFetcher = async (instrumentId, start, end) => {
  const trades: PublicTrade[] = [];
  let pages = 0;
  for await (const page of getClient().listPerpsTrades({ instrumentId, start, end })) {
    for (const t of page.items) {
      trades.push({
        tradeId: String(t.tradeId),
        price: parseFloat(String(t.price)),
        quantity: parseFloat(String(t.quantity)),
        timestamp: Number(t.timestamp),
      });
    }
    if (++pages >= MAX_PAGES_PER_WINDOW) return { trades, complete: false };
  }
  return { trades, complete: true };
};

export const polymarketVerifier: TradeVerifier = {
  // The public trade tape confirms a fill happened, but does not identify either wallet.
  ownershipVerified: false,
  verify: (fills) => verifyAgainstTape(fills, fetchTape),
  async assetClass(instrumentId) {
    if (!instrumentClasses || Date.now() - instrumentClasses.at > INSTRUMENT_TTL_MS) {
      try {
        const instruments = await getClient().fetchPerpsInstruments();
        instrumentClasses = {
          at: Date.now(),
          map: new Map(instruments.map((i) => [Number(i.id), mapCategory(String(i.category))])),
        };
      } catch {
        return instrumentClasses?.map.get(instrumentId) ?? null;
      }
    }
    return instrumentClasses.map.get(instrumentId) ?? null;
  },
};
