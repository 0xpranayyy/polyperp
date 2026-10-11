import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { getPublicMarkets } from '@/lib/server/public-markets';
import { PRIVATE_PAGE } from '@/lib/seo';

/**
 * The terminal is an app view, not a landing page: each market's public page
 * (/markets/btc) is what search engines index. This keeps a useful tab title.
 */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const market = (await getPublicMarkets().catch(() => [])).find((m) => m.id === id);
  const sym = market ? (market.displaySymbol ?? market.symbol).replace(/-USD$/, '') : null;
  return { ...PRIVATE_PAGE, title: sym ? `Trade ${sym} perps` : 'Terminal' };
}

export default function TradeLayout({ children }: { children: ReactNode }) {
  return children;
}
