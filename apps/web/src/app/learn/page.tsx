import type { Metadata } from 'next';
import { JsonLd } from '@/components/json-ld';
import { LandingPage } from '@/components/landing/landing-page';
import { APP_URL } from '@/lib/brand';
import { FAQ } from '@/lib/faq';
import { pageMetadata } from '@/lib/seo';

export const metadata: Metadata = pageMetadata({
  title: 'Learn PerpsX',
  description: 'Understand perpetual markets, funding, margin, order execution and the PerpsX trading terminal.',
  path: '/learn',
});

const FAQ_DATA = {
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  url: `${APP_URL}/learn#faq`,
  mainEntity: FAQ.map(({ q, a }) => ({
    '@type': 'Question',
    name: q,
    acceptedAnswer: { '@type': 'Answer', text: a },
  })),
};

export default function LearnPage() {
  return (
    <>
      <JsonLd data={FAQ_DATA} />
      <LandingPage />
    </>
  );
}
