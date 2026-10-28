export type MarketScopedRecord = { marketId: string };

/** Account activity is unfiltered by default; pass a market id only for an explicit scope. */
export function filterByMarket<T extends MarketScopedRecord>(records: readonly T[], marketId?: string): T[] {
  return marketId ? records.filter((record) => record.marketId === marketId) : [...records];
}
