import type { MetadataRoute } from 'next';
import { APP_URL } from '@/lib/brand';

export default function robots(): MetadataRoute.Robots {
  return {
    // UI routes use explicit noindex metadata. Let crawlers fetch those tags;
    // robots.txt is not an access-control mechanism. API endpoints stay blocked.
    rules: [{ userAgent: '*', allow: '/', disallow: ['/api/'] }],
    sitemap: `${APP_URL}/sitemap.xml`,
  };
}
