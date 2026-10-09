import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, ArrowUpRight, Keyboard, LifeBuoy, Sparkles } from 'lucide-react';
import { DocsIcon } from '@/components/docs/docs-icon';
import { DOC_CATEGORIES } from '@/lib/docs/categories';
import { getDocsMeta } from '@/lib/docs/load';
import { DEFAULT_TRADE_HREF } from '@/lib/config';

export const metadata: Metadata = { title: 'Documentation' };

const QUICK = [
  { href: '/docs/quickstart', title: 'Quickstart', body: 'Wallet to first fill in five steps.', icon: Sparkles },
  { href: '/docs/keyboard-shortcuts', title: 'Keyboard shortcuts', body: 'Trade without touching the mouse.', icon: Keyboard },
  { href: '/docs/troubleshooting', title: 'Troubleshooting', body: 'What every message means and what to do.', icon: LifeBuoy },
];

export default function DocsHome() {
  const docs = getDocsMeta();
  return (
    <div className="docs-enter">
      <header className="relative overflow-hidden rounded-[1.75rem] border border-white/[0.08] bg-gradient-to-br from-white/[0.05] via-white/[0.015] to-transparent px-6 py-10 sm:px-10 sm:py-14">
        <div aria-hidden className="footer-grid absolute inset-0 -z-10 opacity-70" />
        <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-brand/20 bg-brand/[0.07] px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-brand">
          <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-brand shadow-[0_0_10px_rgba(201,255,51,0.8)]" />
          PerpsX Docs
        </p>
        <h1 className="max-w-2xl text-3xl sm:text-5xl font-semibold tracking-[var(--tracking-display)] leading-[1.05]">
          Everything you need to trade perps with confidence.
        </h1>
        <p className="mt-4 max-w-xl text-sm sm:text-base text-white/60">
          Guides for your first order, the mechanics behind margin and funding, and a reference for every message and shortcut.
        </p>
        <div className="mt-7 flex flex-wrap gap-2.5">
          <Link href="/docs/quickstart" className="group inline-flex h-10 items-center gap-1.5 rounded-full bg-brand px-5 text-sm font-semibold text-black shadow-[0_0_28px_rgba(201,255,51,0.3)] focus-ring">
            Start with the Quickstart
            <ArrowRight aria-hidden="true" size={15} className="transition-transform group-hover:translate-x-0.5" />
          </Link>
          <Link href={DEFAULT_TRADE_HREF} className="inline-flex h-10 items-center gap-1.5 rounded-full border border-white/[0.14] px-5 text-sm font-medium text-white hover:bg-white/[0.06] transition-colors focus-ring">
            Open The Terminal <ArrowUpRight aria-hidden="true" size={15} />
          </Link>
        </div>
        <p className="mt-6 text-xs text-text-dim">Tip: press <kbd className="rounded border border-white/[0.12] px-1.5 py-0.5 text-[10px]">/</kbd> to search the docs.</p>
      </header>

      <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {QUICK.map(({ href, title, body, icon: Icon }, i) => (
          <li key={href} className="docs-enter" style={{ animationDelay: `${80 + i * 60}ms` }}>
            <Link href={href} className="docs-card group flex h-full items-start gap-3 rounded-[var(--radius-panel)] border border-white/[0.08] bg-white/[0.02] p-4 focus-ring">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.04] text-brand">
                <Icon aria-hidden="true" size={16} />
              </span>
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

      <h2 className="mt-12 mb-4 text-sm font-semibold uppercase tracking-[0.16em] text-text-dim">Browse by topic</h2>
      <div className="grid gap-4 md:grid-cols-2">
        {DOC_CATEGORIES.map((cat, i) => {
          const items = docs.filter((d) => d.category === cat.id);
          return (
            <section
              key={cat.id}
              aria-labelledby={`cat-${cat.id}`}
              className="docs-card docs-enter relative overflow-hidden rounded-[var(--radius-panel)] border border-white/[0.08] bg-white/[0.02] p-5"
              style={{ animationDelay: `${160 + i * 70}ms`, ['--accent' as string]: cat.accent }}
            >
              <div aria-hidden className="absolute -right-10 -top-10 h-32 w-32 rounded-full blur-3xl opacity-20" style={{ background: cat.accent }} />
              <div className="relative flex items-center gap-3 mb-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/[0.08] bg-black/30">
                  <DocsIcon name={cat.icon} size={18} color={cat.accent} />
                </span>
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
