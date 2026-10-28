import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { JsonLd } from '@/components/json-ld';
import { BlogContent } from '@/components/blog/blog-content';
import { APP_URL } from '@/lib/brand';
import { pageMetadata } from '@/lib/seo';
import { BLOG_CATEGORIES, getPublishedPost } from '@/lib/server/blog';
import { rewardsDb } from '@/lib/server/rewards/postgres';

export const dynamic = 'force-dynamic';

const load = cache(async (slug: string) => getPublishedPost(await rewardsDb(), slug));

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const post = await load(slug);
  if (!post) return { title: 'Article not found', robots: { index: false, follow: false } };
  const title = post.seoTitle || post.title;
  const description = post.seoDescription || post.summary;
  return { ...pageMetadata({ title, description, path: `/blog/${post.slug}` }), openGraph: {
    type: 'article', siteName: 'PerpsX', locale: 'en_US', url: `/blog/${post.slug}`, title, description,
    publishedTime: post.publishAt ?? undefined, authors: [post.author], images: post.coverImage ? [{ url: post.coverImage, alt: post.coverAlt }] : undefined,
  } };
}

export default async function BlogArticlePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const post = await load(slug);
  if (!post) notFound();
  const category = BLOG_CATEGORIES.find((item) => item.id === post.category)?.label;
  const structured = { '@context': 'https://schema.org', '@type': 'BlogPosting', headline: post.title, description: post.summary,
    datePublished: post.publishAt, dateModified: post.updatedAt, author: { '@type': 'Organization', name: post.author },
    publisher: { '@type': 'Organization', name: 'PerpsX' }, mainEntityOfPage: `${APP_URL}/blog/${post.slug}`,
    ...(post.coverImage ? { image: post.coverImage } : {}), articleSection: category };
  return <main className="mx-auto min-h-[70vh] max-w-[900px] px-4 pb-24 pt-10 sm:px-8 sm:pt-16">
    <JsonLd data={structured} />
    <Link href="/blog" className="text-sm text-text-muted transition hover:text-brand">← All stories</Link>
    <header className="mt-10 border-b border-white/10 pb-9"><p className="text-xs font-semibold uppercase tracking-[.2em] text-brand">{category}</p><h1 className="mt-4 text-4xl font-semibold leading-tight tracking-tight sm:text-6xl">{post.title}</h1><p className="mt-5 text-lg leading-8 text-text-muted">{post.summary}</p><div className="mt-6 flex flex-wrap gap-x-4 gap-y-2 text-sm text-text-dim"><span>{post.author}</span>{post.publishAt && <time dateTime={post.publishAt}>{new Intl.DateTimeFormat('en', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(post.publishAt))} UTC</time>}</div></header>
    {post.coverImage && <figure className="my-9 overflow-hidden rounded-3xl border border-white/10">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={post.coverImage} alt={post.coverAlt} className="max-h-[560px] w-full object-cover" />
    </figure>}
    <BlogContent document={post.content} className="mt-9" mediaBase={process.env.R2_MEDIA_PUBLIC_BASE_URL || `${APP_URL}/blog-media`} />
  </main>;
}
