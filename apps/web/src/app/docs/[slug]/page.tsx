import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, ArrowRight, Clock } from 'lucide-react';
import { DocsEnhancer, DocsToc } from '@/components/docs/docs-toc';
import { JsonLd } from '@/components/json-ld';
import { APP_URL, BRAND } from '@/lib/brand';
import { DOC_CATEGORIES } from '@/lib/docs/categories';
import { getAllDocs, getDoc } from '@/lib/docs/load';
import { pageMetadata } from '@/lib/seo';

export function generateStaticParams() {
  return getAllDocs().map((d) => ({ slug: d.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const doc = getDoc((await params).slug);
  return doc ? pageMetadata({ title: doc.title, description: doc.description, path: `/docs/${doc.slug}` }) : {};
}

export default async function DocPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const doc = getDoc(slug);
  if (!doc) notFound();
  const all = getAllDocs();
  const index = all.findIndex((d) => d.slug === slug);
  const prev = all[index - 1];
  const next = all[index + 1];
  const category = DOC_CATEGORIES.find((c) => c.id === doc.category)!;

  const url = `${APP_URL}/docs/${doc.slug}`;
  const structured = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'TechArticle',
        headline: doc.title,
        description: doc.description,
        url,
        inLanguage: 'en',
        publisher: { '@type': 'Organization', name: BRAND.name, url: APP_URL },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Docs', item: `${APP_URL}/docs` },
          { '@type': 'ListItem', position: 2, name: doc.title, item: url },
        ],
      },
    ],
  };

  return (
    <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_200px] xl:gap-12">
      <JsonLd data={structured} />
      <DocsEnhancer />
      <article className="docs-enter min-w-0 max-w-[760px]">
        <nav aria-label="Breadcrumb" className="mb-5 flex items-center gap-1.5 text-xs text-text-dim">
          <Link href="/docs" className="hover:text-white transition-colors">Docs</Link>
          <span aria-hidden>/</span>
          <span>{category.title}</span>
        </nav>
        <header className="mb-8 border-b border-white/[0.07] pb-8">
          <h1 className="text-3xl sm:text-[2.6rem] font-semibold tracking-[var(--tracking-display)] leading-[1.1]">{doc.title}</h1>
          <p className="mt-3 text-base text-white/60 leading-relaxed">{doc.description}</p>
          <p className="mt-4 inline-flex items-center gap-1.5 text-xs text-text-dim">
            <Clock aria-hidden="true" size={12} />{doc.readingMinutes} min read
          </p>
        </header>

        {/* Generated at build time from repo Markdown we author; not user content. */}
        <div className="docs-prose" dangerouslySetInnerHTML={{ __html: doc.html }} />

        <nav aria-label="Pagination" className="mt-14 grid grid-cols-1 gap-3 border-t border-white/[0.07] pt-8 sm:grid-cols-2">
          {prev ? (
            <Link href={`/docs/${prev.slug}`} className="docs-card group rounded-[var(--radius-panel)] border border-white/[0.08] bg-white/[0.02] p-4 focus-ring">
              <span className="flex items-center gap-1.5 text-xs text-text-dim"><ArrowLeft aria-hidden="true" size={12} className="transition-transform group-hover:-translate-x-0.5" />Previous</span>
              <span className="mt-1 block text-sm font-medium text-white">{prev.title}</span>
            </Link>
          ) : <span />}
          {next && (
            <Link href={`/docs/${next.slug}`} className="docs-card group rounded-[var(--radius-panel)] border border-white/[0.08] bg-white/[0.02] p-4 text-right focus-ring">
              <span className="flex items-center justify-end gap-1.5 text-xs text-text-dim">Next<ArrowRight aria-hidden="true" size={12} className="transition-transform group-hover:translate-x-0.5" /></span>
              <span className="mt-1 block text-sm font-medium text-white">{next.title}</span>
            </Link>
          )}
        </nav>
      </article>
      <aside className="hidden xl:block">
        <div className="sticky top-[calc(5rem+28px)]">
          <DocsToc headings={doc.headings} />
        </div>
      </aside>
    </div>
  );
}
