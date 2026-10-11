import type { Metadata } from 'next';
import { BRAND } from '@/lib/brand';

const SHARE_IMAGE = { url: '/opengraph-image', width: 1200, height: 630, alt: `${BRAND.name}: perpetual futures trading on Polymarket Perps` };

/** Account and tool pages: kept out of search results, links still followed. */
export const PRIVATE_PAGE: Metadata = { robots: { index: false, follow: true } };

/**
 * Metadata for a public page: title, description, canonical URL, and matching
 * Open Graph and X cards. Next replaces a parent's openGraph object instead of
 * merging it, so every public page sets its own rather than inheriting the
 * home page's.
 */
export function pageMetadata({ title, description, path, absoluteTitle = false }: {
  title: string;
  description: string;
  /** Path from the site root, e.g. '/markets'. */
  path: string;
  /** Use the title as-is instead of appending the brand. */
  absoluteTitle?: boolean;
}): Metadata {
  const full = absoluteTitle ? title : `${title} | ${BRAND.name}`;
  return {
    title: absoluteTitle ? { absolute: title } : title,
    description,
    alternates: { canonical: path },
    // A page that sets openGraph loses the parent's file-based image, so name it.
    openGraph: { type: 'website', siteName: BRAND.name, locale: 'en_US', url: path, title: full, description, images: [SHARE_IMAGE] },
    twitter: { card: 'summary_large_image', title: full, description, images: [SHARE_IMAGE.url] },
  };
}

/** Server-side read of the Rewards flag (lib/feature-flags is a client module). */
export const rewardsPublic = () => ['true', '1'].includes(process.env.NEXT_PUBLIC_FF_REWARDS ?? '');
