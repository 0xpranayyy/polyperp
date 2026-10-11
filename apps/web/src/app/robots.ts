import type { MetadataRoute } from 'next';
import { APP_URL } from '@/lib/brand';

/**
 * Account pages are crawlable on purpose: they carry `noindex`, which search
 * engines can only see if they may fetch the page. Blocking them here would let
 * a linked URL be indexed without its content.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: ['/api/', '/admin', '/emails-preview'] }],
    sitemap: `${APP_URL}/sitemap.xml`,
  };
}
