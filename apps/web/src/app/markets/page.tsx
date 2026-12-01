import type { Metadata } from 'next';
import Link from 'next/link';
import type { AssetClass, Market } from '@polyperp/shared';
import { JsonLd } from '@/components/json-ld';
import { MarketsOverview } from '@/components/markets-overview';
import { APP_URL } from '@/lib/brand';
import { marketSlug } from '@/lib/market-slug';
import { getPublicMarkets } from '@/lib/server/public-markets';
import { pageMetadata } from '@/lib/seo';

export const revalidate = 300;

export const metadata: Metadata = pageMetadata({
  title: 'Perps Markets: Crypto, Stocks & Commodities',
  description: 'Every perpetual futures market on Polymarket Perps: live prices, 24h change, funding rates, open interest and volume for crypto, stocks and commodities.',
  path: '/markets',
});

const GROUPS: { cls: AssetClass; title: string }[] = [
  { cls: 'crypto', title: 'Crypto' },
  { cls: 'equity', title: 'Stocks' },
  { cls: 'index', title: 'Indices' },
  { cls: 'commodity', title: 'Commodities' },
  { cls: 'other', title: 'Other' },
];

const ticker = (m: Market) => (m.displaySymbol ?? m.symbol).replace(/-USD$/, '');

/** Plain links to every market page, rendered on the server so search engines can follow them. */
function MarketDirectory({ markets }: { markets: Market[] }) {
  return (
    <section aria-labelledby="directory-heading" className="mt-12 border-t border-border pt-8">
      <h2 id="directory-heading" className="text-sm font-semibold">All perpetual futures markets</h2>
      <div className="mt-5 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
        {GROUPS.map(({ cls, title }) => {
          const list = markets.filter((m) => m.assetClass === cls).sort((a, b) => ticker(a).localeCompare(ticker(b)));
          if (!list.length) return null;
          return (
            <div key={cls}>
              <h3 className="text-xs text-text-muted">{title}</h3>
              <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1.5 text-xs">
                {list.map((m) => (
                  <li key={m.id}>
                    <Link href={`/markets/${marketSlug(m)}`} className="text-text-dim transition-colors hover:text-white">{ticker(m)} perps</Link>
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

export default async function MarketsPage() {
  // The live table works without this; an outage only drops the directory.
  const markets = await getPublicMarkets().catch(() => [] as Market[]);
  const itemList = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: 'Perpetual futures markets',
    itemListElement: markets.map((m, i) => ({ '@type': 'ListItem', position: i + 1, name: `${ticker(m)} perpetual futures`, url: `${APP_URL}/markets/${marketSlug(m)}` })),
  };
  return (
    <>
      {markets.length > 0 && <JsonLd data={itemList} />}
      <MarketsOverview
        initialMarkets={markets}
        directory={markets.length > 0 ? <MarketDirectory markets={markets} /> : undefined}
      />
    </>
  );
}
