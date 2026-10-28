import { describe, expect, it } from 'vitest';
import robots from '../app/robots';
import { APP_URL } from './brand';
import { HOME_PAGE_DESCRIPTION, HOME_PAGE_TITLE, INVITE_PAGE, PRIVATE_PAGE, pageMetadata } from './seo';
import { buildPublicSitemap } from '../app/sitemap';

describe('public SEO metadata', () => {
  it('uses concise, accurate homepage title and description', () => {
    const metadata = pageMetadata({ title: HOME_PAGE_TITLE, description: HOME_PAGE_DESCRIPTION, path: '/', absoluteTitle: true });
    expect(metadata.title).toEqual({ absolute: 'PerpsX — Perpetuals Trading Terminal for Polymarket' });
    expect(metadata.description).toContain('powered by Polymarket');
    expect(metadata.description).toContain('Private beta access is invite-only');
    expect(metadata.alternates?.canonical).toBe('/');
    expect(metadata.openGraph).toMatchObject({ title: HOME_PAGE_TITLE, url: '/' });
    expect(metadata.twitter).toMatchObject({ title: HOME_PAGE_TITLE });
  });

  it('sets a single absolute canonical and consistent social metadata', () => {
    const metadata = pageMetadata({ title: 'Markets', description: 'Browse public markets.', path: '/markets' });
    expect(metadata.alternates?.canonical).toBe('/markets');
    expect(metadata.description).toBe('Browse public markets.');
    expect(metadata.openGraph).toMatchObject({ url: '/markets', title: 'Markets | PerpsX' });
    expect(metadata.twitter).toMatchObject({ card: 'summary_large_image', title: 'Markets | PerpsX' });
  });

  it('marks user and invite routes noindex, with invite links canonicalized without their code', () => {
    expect(PRIVATE_PAGE.robots).toEqual({ index: false, follow: true });
    expect(INVITE_PAGE).toMatchObject({
      alternates: { canonical: '/invite' },
      robots: { index: false, follow: false },
    });
  });

  it('allows crawlers to read noindex metadata while excluding APIs', () => {
    expect(robots().rules).toEqual([{ userAgent: '*', allow: '/', disallow: ['/api/'] }]);
  });

  it('lists only public pages and omits unverifiable last-modified dates', () => {
    const entries = buildPublicSitemap([{ symbol: 'BTC-USD' }], [{ slug: 'perps-basics' }], ['launch-notes']);
    const urls = entries.map((entry) => entry.url);
    expect(urls).toContain(`${APP_URL}/`);
    expect(urls).toContain(`${APP_URL}/markets/btc`);
    expect(urls).toContain(`${APP_URL}/docs/perps-basics`);
    expect(urls).toContain(`${APP_URL}/blog`);
    expect(urls).toContain(`${APP_URL}/blog/launch-notes`);
    expect(urls).toContain(`${APP_URL}/legal/rewards`);
    expect(urls).not.toContain(`${APP_URL}/invite`);
    expect(urls).not.toContain(`${APP_URL}/rewards`);
    expect(urls.some((url) => /\/(admin|profile|wallet|portfolio|history|settings|trade)\b/.test(url))).toBe(false);
    expect(entries.every((entry) => entry.lastModified == null)).toBe(true);
    expect(urls.every((url) => url.startsWith('https://www.perpsxdex.xyz'))).toBe(true);
  });
});
