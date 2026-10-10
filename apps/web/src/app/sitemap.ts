import type { MetadataRoute } from 'next';
import { APP_URL } from '@/lib/brand';
import { marketSlug } from '@/lib/market-slug';
import { getPublicMarkets } from '@/lib/server/public-markets';

export const revalidate = 3600;

const STATIC = ['', '/markets', '/docs', '/rewards', '/legal/terms', '/legal/privacy', '/legal/risk', '/legal/fees', '/legal/cookies'];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const markets = await getPublicMarkets().catch(() => []);
  return [
    ...STATIC.map((p) => ({ url: `${APP_URL}${p}`, lastModified: now, changeFrequency: 'weekly' as const, priority: p === '' ? 1 : 0.6 })),
    ...markets.map((m) => ({ url: `${APP_URL}/markets/${marketSlug(m)}`, lastModified: now, changeFrequency: 'hourly' as const, priority: 0.8 })),
  ];
}
