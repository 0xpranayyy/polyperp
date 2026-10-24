import type { MetadataRoute } from 'next';
import { APP_URL } from '@/lib/brand';
import { getAllDocs } from '@/lib/docs/load';
import { marketSlug } from '@/lib/market-slug';
import { getPublicMarkets } from '@/lib/server/public-markets';
import { rewardsPublic } from '@/lib/seo';

export const revalidate = 3600;

type Entry = MetadataRoute.Sitemap[number];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const rewards = rewardsPublic();
  const page = (path: string, priority: number, changeFrequency: Entry['changeFrequency']): Entry =>
    ({ url: `${APP_URL}${path}`, lastModified: now, changeFrequency, priority });

  const markets = await getPublicMarkets().catch(() => []);
  return [
    page('', 1, 'daily'),
    page('/markets', 0.9, 'hourly'),
    ...markets.map((m) => page(`/markets/${marketSlug(m)}`, 0.8, 'hourly')),
    page('/docs', 0.7, 'weekly'),
    page('/status', 0.4, 'hourly'),
    page('/whitepaper', 0.6, 'monthly'),
    ...getAllDocs().map((d) => page(`/docs/${d.slug}`, 0.6, 'monthly')),
    ...(rewards ? [page('/rewards', 0.6, 'daily'), page('/legal/rewards', 0.3, 'yearly')] : []),
    ...['terms', 'privacy', 'risk', 'fees', 'cookies'].map((p) => page(`/legal/${p}`, 0.3, 'yearly')),
  ];
}
