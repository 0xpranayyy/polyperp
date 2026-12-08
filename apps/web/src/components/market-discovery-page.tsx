import { Suspense } from 'react';
import Link from 'next/link';
import type { AssetClass, Market } from '@polyperp/shared';
import { JsonLd } from '@/components/json-ld';
import { MarketsOverview } from '@/components/markets-overview';
import { APP_URL } from '@/lib/brand';
import { marketSlug } from '@/lib/market-slug';
import { getPublicMarkets } from '@/lib/server/public-markets';

const GROUPS: { cls: AssetClass; title: string }[] = [
  { cls: 'crypto', title: 'Crypto' },
  { cls: 'equity', title: 'Stocks' },
  { cls: 'index', title: 'Indices' },
  { cls: 'commodity', title: 'Commodities' },
  { cls: 'other', title: 'Other' },
];

const ticker = (market: Market) => (market.displaySymbol ?? market.symbol).replace(/-USD$/, '');

/** Server-render direct links so crawlers can reach every listed market. */
function MarketDirectory({ markets }: { markets: Market[] }) {
  return (
    <section aria-labelledby="directory-heading" className="mt-12 border-t border-border pt-8">
      <h2 id="directory-heading" className="text-sm font-semibold">All perpetual futures markets</h2>
      <div className="mt-5 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
        {GROUPS.map(({ cls, title }) => {
          const list = markets.filter((market) => market.assetClass === cls).sort((a, b) => ticker(a).localeCompare(ticker(b)));
          if (!list.length) return null;
          return (
            <div key={cls}>
              <h3 className="text-xs text-text-muted">{title}</h3>
              <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1.5 text-xs">
                {list.map((market) => (
                  <li key={market.id}>
                    <Link href={`/markets/${marketSlug(market)}`} className="text-text-dim transition-colors hover:text-white">
                      {ticker(market)} perps
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </section>
  );
}

async function MarketDirectoryData() {
  // This supplemental SEO directory streams separately so the live list never waits on the API.
  const markets = await getPublicMarkets().catch(() => [] as Market[]);
  if (!markets.length) return null;

  const itemList = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: 'Perpetual futures markets',
    itemListElement: markets.map((market, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: `${ticker(market)} perpetual futures`,
      url: `${APP_URL}/markets/${marketSlug(market)}`,
    })),
  };

  return (
    <>
      <JsonLd data={itemList} />
      <div className="mx-auto max-w-[1560px] px-4 sm:px-6 lg:px-8">
        <MarketDirectory markets={markets} />
      </div>
    </>
  );
}

export function MarketDiscoveryPage() {
  return (
    <>
      <MarketsOverview />
      <Suspense fallback={null}>
        <MarketDirectoryData />
      </Suspense>
    </>
  );
}
