import type { Market } from '@polyperp/shared';
import { calcFundingRate } from '@polyperp/shared';
import { fetchExternalIndexPrices } from './feeds';

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export class OracleService {
  private dayOpen = new Map<string, number>();

  init(markets: Market[]): void {
    for (const m of markets) {
      this.dayOpen.set(m.id, m.indexPrice);
    }
  }

  async updateMarket(market: Market, perpMid: number | null): Promise<Market> {
    const feeds = await fetchExternalIndexPrices([market.id]);
    const feedPrice = feeds.get(market.id) ?? market.indexPrice;

    // Polymarket-style: index from external feed; mark blends index + perp mid
    const indexPrice = feedPrice;
    const perpPrice = perpMid ?? market.perpPrice ?? indexPrice;
    const markPrice = indexPrice * 0.6 + perpPrice * 0.4;
    const fundingRate = calcFundingRate(perpPrice, indexPrice);

    const open = this.dayOpen.get(market.id) ?? indexPrice;
    if (!this.dayOpen.has(market.id)) this.dayOpen.set(market.id, indexPrice);

    return {
      ...market,
      indexPrice,
      markPrice,
      perpPrice,
      fundingRate,
      change24h: open > 0 ? ((indexPrice - open) / open) * 100 : 0,
    };
  }
}

export const oracle = new OracleService();
