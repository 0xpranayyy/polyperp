import type { Metadata } from 'next';
import Link from 'next/link';
import { pageMetadata } from '@/lib/seo';
import { BLOG_CATEGORIES, listPublishedPosts } from '@/lib/server/blog';
import { rewardsDb } from '@/lib/server/rewards/postgres';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = pageMetadata({ title: 'PerpsX Blog', description: 'Product updates, engineering notes and guides from the PerpsX team.', path: '/blog' });

export default async function BlogPage({ searchParams }: { searchParams: Promise<{ category?: string }> }) {
  const { category: selected } = await searchParams;
  const category = BLOG_CATEGORIES.some((item) => item.id === selected) ? selected : null;
  const posts = await listPublishedPosts(await rewardsDb(), category);
  return <main className="mx-auto min-h-[70vh] max-w-[1320px] px-4 pb-20 pt-12 sm:px-8 sm:pt-20">
    <div className="mb-10 max-w-2xl"><p className="mb-3 text-xs font-semibold uppercase tracking-[.22em] text-brand">PerpsX journal</p><h1 className="text-4xl font-semibold tracking-tight sm:text-6xl">Notes from the terminal.</h1><p className="mt-5 text-base leading-7 text-text-muted sm:text-lg">Product updates, practical guides, and a look at the systems behind PerpsX.</p></div>
    <nav aria-label="Filter articles" className="mb-8 flex flex-wrap gap-2"><Link className={`rounded-full border px-4 py-2 text-sm ${!category ? 'border-brand/50 bg-brand/10 text-white' : 'border-border text-text-muted hover:text-white'}`} href="/blog">All stories</Link>{BLOG_CATEGORIES.map((item) => <Link key={item.id} href={`/blog?category=${item.id}`} className={`rounded-full border px-4 py-2 text-sm ${category === item.id ? 'border-brand/50 bg-brand/10 text-white' : 'border-border text-text-muted hover:text-white'}`}>{item.label}</Link>)}</nav>
    {posts.length ? <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{posts.map((post) => <article key={post.id} className="overflow-hidden rounded-3xl border border-white/10 bg-[#0d0f0e]/85 transition hover:border-brand/30">
      <Link href={`/blog/${post.slug}`} className="group block h-full"><div className="aspect-[16/9] overflow-hidden bg-white/[.03]">{post.coverImage ? <><span className="sr-only">Article cover: {post.coverAlt}</span>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={post.coverImage} alt={post.coverAlt} loading="lazy" className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.025]" />
      </> : <div aria-hidden="true" className="h-full bg-[radial-gradient(ellipse_at_70%_20%,rgba(189,255,43,.13),transparent_45%),linear-gradient(135deg,#131714,#090a09)]" />}</div>
      <div className="p-5 sm:p-6"><div className="flex items-center gap-3 text-xs text-text-dim"><span className="text-brand">{BLOG_CATEGORIES.find((item) => item.id === post.category)?.label}</span><time dateTime={post.publishAt ?? undefined}>{post.publishAt ? new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(post.publishAt)) : ''}</time></div><h2 className="mt-4 text-xl font-semibold tracking-tight group-hover:text-brand">{post.title}</h2><p className="mt-2 line-clamp-3 text-sm leading-6 text-text-muted">{post.summary}</p><p className="mt-5 text-xs text-text-dim">By {post.author}</p></div></Link>
    </article>)}</div> : <div className="rounded-3xl border border-white/10 bg-white/[.02] px-6 py-14 text-center"><p className="text-lg font-medium">No published stories yet</p><p className="mt-2 text-sm text-text-muted">Check back for product news and guides.</p></div>}
  </main>;
}
