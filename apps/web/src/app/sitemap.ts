import type { MetadataRoute } from 'next';
import type { Market } from '@polyperp/shared';
import { APP_URL } from '@/lib/brand';
import { getAllDocs } from '@/lib/docs/load';
import { marketSlug } from '@/lib/market-slug';
import { getPublicMarkets } from '@/lib/server/public-markets';

export const revalidate = 3600;

type Entry = MetadataRoute.Sitemap[number];

/** Only public, anonymous pages belong here. Account and invite routes are noindex. */
export function buildPublicSitemap(markets: Pick<Market, 'symbol'>[], docs: { slug: string }[]): MetadataRoute.Sitemap {
  const page = (path: string): Entry => ({ url: `${APP_URL}${path}` });
  return [
    page('/'),
    page('/markets'),
    ...markets.map((m) => page(`/markets/${marketSlug(m)}`)),
    page('/docs'),
    page('/status'),
    page('/whitepaper'),
    ...docs.map((d) => page(`/docs/${d.slug}`)),
    ...['terms', 'privacy', 'risk', 'fees', 'cookies', 'rewards'].map((p) => page(`/legal/${p}`)),
  ];
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const markets = await getPublicMarkets();
  return buildPublicSitemap(markets, getAllDocs());
}
