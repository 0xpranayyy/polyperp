import type { Metadata } from 'next';
import { BRAND } from '@/lib/brand';

const SHARE_IMAGE = { url: '/opengraph-image', width: 1200, height: 630, alt: `${BRAND.name}: perpetual futures trading on Polymarket Perps` };

export const HOME_PAGE_TITLE = `${BRAND.name} — Perpetuals Trading Terminal for Polymarket`;
export const HOME_PAGE_DESCRIPTION = 'PerpsX is a perpetuals trading terminal powered by Polymarket. Browse crypto, stock, index and commodity markets, review funding and open interest, and trade from your own wallet. Private beta access is invite-only.';

/** Account and tool pages: kept out of search results, links still followed. */
export const PRIVATE_PAGE: Metadata = { robots: { index: false, follow: true } };

/** Invite links contain redeemable codes in their query string. Keep the route out of search. */
export const INVITE_PAGE: Metadata = {
  title: 'PerpsX private beta access',
  description: 'Redeem a PerpsX private beta invite.',
  alternates: { canonical: '/invite' },
  robots: { index: false, follow: false },
};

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
