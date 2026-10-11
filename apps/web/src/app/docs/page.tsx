import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/seo';
import Link from 'next/link';
import { ArrowRight, Keyboard, LifeBuoy, Sparkles } from 'lucide-react';
import { DocsIcon } from '@/components/docs/docs-icon';
import { DOC_CATEGORIES } from '@/lib/docs/categories';
import { getDocsMeta } from '@/lib/docs/load';

export const metadata: Metadata = pageMetadata({
  title: 'Documentation',
  description: 'Guides for trading perpetual futures on PerpsX: wallet and sessions, orders, margin, funding, liquidation, fees, shortcuts and troubleshooting.',
  path: '/docs',
});

const QUICK = [
  { href: '/docs/quickstart', title: 'Quickstart', body: 'Wallet to first fill in five steps.', icon: Sparkles },
  { href: '/docs/keyboard-shortcuts', title: 'Keyboard shortcuts', body: 'Trade without touching the mouse.', icon: Keyboard },
  { href: '/docs/troubleshooting', title: 'Troubleshooting', body: 'What every message means and what to do.', icon: LifeBuoy },
];

export default function DocsHome() {
  const docs = getDocsMeta();
  return (
    <div className="docs-enter">
      <header className="border-b border-white/[0.07] pb-8">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Documentation</h1>
        <p className="mt-3 max-w-xl text-white/60">
          How to use PerpsX: placing orders, how margin and funding work on Polymarket Perps, and what each message in the app means.
          New here? Start with the <Link href="/docs/quickstart" className="text-white underline decoration-white/30 underline-offset-4 hover:decoration-white">Quickstart</Link>.
        </p>
        <p className="mt-4 text-xs text-text-dim">Press <kbd className="rounded border border-white/[0.12] px-1.5 py-0.5 text-[10px]">/</kbd> to search.</p>
      </header>

      <ul className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {QUICK.map(({ href, title, body, icon: Icon }) => (
          <li key={href}>
            <Link href={href} className="docs-card group flex h-full items-start gap-3 rounded-[var(--radius-panel)] border border-white/[0.08] bg-white/[0.02] p-4 focus-ring">
              <Icon aria-hidden="true" size={16} className="mt-0.5 shrink-0 text-text-dim transition-colors group-hover:text-brand" />
              <span className="min-w-0">
                <span className="flex items-center gap-1 text-sm font-medium text-white">{title}
                  <ArrowRight aria-hidden="true" size={13} className="opacity-0 -translate-x-1 transition-all group-hover:opacity-70 group-hover:translate-x-0" />
                </span>
                <span className="mt-0.5 block text-xs text-text-dim">{body}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>

      <h2 className="mt-12 mb-4 text-lg font-semibold">Topics</h2>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {DOC_CATEGORIES.map((cat) => {
          const items = docs.filter((d) => d.category === cat.id);
          return (
            <section
              key={cat.id}
              aria-labelledby={`cat-${cat.id}`}
              className="rounded-[var(--radius-panel)] border border-white/[0.08] bg-white/[0.02] p-5"
            >
              <div className="relative flex items-center gap-3 mb-3">
                <DocsIcon name={cat.icon} size={18} className="text-text-dim" />
                <div>
                  <h3 id={`cat-${cat.id}`} className="text-base font-semibold">{cat.title}</h3>
                  <p className="text-xs text-text-dim">{cat.blurb}</p>
                </div>
              </div>
              <ul className="relative divide-y divide-white/[0.05]">
                {items.map((d) => (
                  <li key={d.slug}>
                    <Link href={`/docs/${d.slug}`} className="group flex items-center justify-between gap-3 py-2.5 text-sm text-white/70 hover:text-white transition-colors">
                      <span className="min-w-0">
                        <span className="block truncate">{d.title}</span>
                        <span className="block truncate text-xs text-text-dim">{d.description}</span>
                      </span>
                      <ArrowRight aria-hidden="true" size={14} className="shrink-0 text-text-dim transition-transform group-hover:translate-x-0.5 group-hover:text-white" />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
