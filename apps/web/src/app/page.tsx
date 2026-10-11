import type { Metadata } from 'next';
import { JsonLd } from '@/components/json-ld';
import { LandingPage } from '@/components/landing/landing-page';
import { APP_URL, BRAND } from '@/lib/brand';
import { FAQ } from '@/lib/faq';
import { pageMetadata } from '@/lib/seo';

export const metadata: Metadata = pageMetadata({
  title: `${BRAND.name}: Perpetual Futures Trading on Polymarket Perps`,
  description: 'Trade crypto, stock, index and commodity perpetual futures on Polymarket Perps from your own wallet, in a professional terminal. Settled in pUSD.',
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
    {
      '@type': 'FAQPage',
      mainEntity: FAQ.map(({ q, a }) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
    },
  ],
};

export default function HomePage() {
  return (
    <>
      <JsonLd data={STRUCTURED_DATA} />
      <LandingPage />
    </>
  );
}
