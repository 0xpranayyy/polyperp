import type { Metadata } from 'next';
import { JsonLd } from '@/components/json-ld';
import { Footer } from '@/components/footer';
import { MarketDiscoveryPage } from '@/components/market-discovery-page';
import { APP_URL, BRAND } from '@/lib/brand';
import { pageMetadata } from '@/lib/seo';

export const revalidate = 300;

export const metadata: Metadata = pageMetadata({
  title: 'Live perpetual markets: crypto, stocks and commodities',
  description: 'Browse live Polymarket Perps markets with prices, 24-hour change, funding rates, open interest and volume. Open any market in the PerpsX trading terminal.',
  path: '/',
  absoluteTitle: true,
});

const ORG_ID = `${APP_URL}/#organization`;

const STRUCTURED_DATA = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'Organization',
      '@id': ORG_ID,
      name: BRAND.name,
      url: APP_URL,
      logo: { '@type': 'ImageObject', url: `${APP_URL}/icon.png`, width: 512, height: 512 },
    },
    {
      '@type': 'WebSite',
      '@id': `${APP_URL}/#website`,
      name: BRAND.name,
      url: APP_URL,
      publisher: { '@id': ORG_ID },
      inLanguage: 'en',
    },
    {
      '@type': 'WebApplication',
      name: BRAND.name,
      url: APP_URL,
      applicationCategory: 'FinanceApplication',
      operatingSystem: 'Web',
      description: 'A trading terminal for perpetual futures on Polymarket Perps: crypto, stocks, indices and commodities, settled in pUSD.',
      publisher: { '@id': ORG_ID },
    },
  ],
};

export default function HomePage() {
  return (
    <>
      <JsonLd data={STRUCTURED_DATA} />
      <MarketDiscoveryPage />
      <Footer variant="full" />
    </>
  );
}
