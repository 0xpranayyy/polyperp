import type { MetadataRoute } from 'next';
import type { Market } from '@polyperp/shared';
import { APP_URL } from '@/lib/brand';
import { getAllDocs } from '@/lib/docs/load';
import { marketSlug } from '@/lib/market-slug';
import { getPublicMarkets } from '@/lib/server/public-markets';
import { listPublishedSlugs } from '@/lib/server/blog';
import { rewardsDb } from '@/lib/server/rewards/postgres';

export const dynamic = 'force-dynamic';

type Entry = MetadataRoute.Sitemap[number];

/** Only public, anonymous pages belong here. Account and invite routes are noindex. */
export function buildPublicSitemap(markets: Pick<Market, 'symbol'>[], docs: { slug: string }[], blogSlugs: string[] = []): MetadataRoute.Sitemap {
  const page = (path: string): Entry => ({ url: `${APP_URL}${path}` });
  return [
    page('/'),
    page('/learn'),
    ...markets.map((m) => page(`/markets/${marketSlug(m)}`)),
    page('/docs'),
    page('/status'),
    page('/whitepaper'),
    page('/blog'),
    ...blogSlugs.map((slug) => page(`/blog/${slug}`)),
    ...docs.map((d) => page(`/docs/${d.slug}`)),
    ...['terms', 'privacy', 'risk', 'fees', 'cookies', 'rewards'].map((p) => page(`/legal/${p}`)),
  ];
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // The public sitemap must remain available during a database outage. Keep
  // static, docs and market entries and omit only dynamic blog slugs until the
  // publishing store is reachable again.
  const [markets, blogSlugs] = await Promise.all([
    getPublicMarkets(),
    rewardsDb().then(listPublishedSlugs).catch(() => []),
  ]);
  return buildPublicSitemap(markets, getAllDocs(), blogSlugs);
}
