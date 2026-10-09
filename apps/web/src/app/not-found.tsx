import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, BookOpen, LayoutGrid, TrendingUp } from 'lucide-react';
import { BrandIcon } from '@/components/brand/logo';
import { DEFAULT_TRADE_HREF } from '@/lib/config';

export const metadata: Metadata = { title: 'Page not found' };

const LINKS = [
  { href: '/markets', label: 'Browse markets', body: 'Every listed perpetual', icon: LayoutGrid },
  { href: DEFAULT_TRADE_HREF, label: 'Open The Terminal', body: 'Chart, book and order entry', icon: TrendingUp },
  { href: '/docs', label: 'Read the docs', body: 'Guides and reference', icon: BookOpen },
];

export default function NotFound() {
  return (
    <div className="relative mx-auto flex min-h-[70vh] max-w-[720px] flex-col items-center justify-center px-4 py-16 text-center">
      <div aria-hidden className="footer-grid absolute inset-0 -z-10 opacity-60" />
      <div aria-hidden className="absolute left-1/2 top-1/3 -z-10 h-72 w-72 -translate-x-1/2 rounded-full bg-brand/[0.08] blur-3xl" />
      <BrandIcon size="md" className="mb-6 opacity-95" />
      <p className="font-data text-[5rem] sm:text-[7rem] font-semibold leading-none tracking-[-0.06em] text-transparent [-webkit-text-stroke:1px_rgba(255,255,255,0.25)]">404</p>
      <h1 className="mt-4 text-2xl font-semibold tracking-tight">This page is not on the book</h1>
      <p className="mt-2 max-w-md text-sm text-text-muted">
        The link may be old or mistyped. Markets that have settled or been delisted no longer have a trading page.
      </p>
      <ul className="mt-8 grid w-full gap-3 sm:grid-cols-3">
        {LINKS.map(({ href, label, body, icon: Icon }) => (
          <li key={href}>
            <Link href={href} className="surface-card surface-card--interactive group flex h-full flex-col items-start gap-2 rounded-[var(--radius-panel)] border border-border p-4 text-left focus-ring">
              <Icon aria-hidden="true" size={16} className="text-brand" />
              <span className="flex items-center gap-1 text-sm font-medium">{label}<ArrowRight aria-hidden="true" size={13} className="transition-transform group-hover:translate-x-0.5" /></span>
              <span className="text-xs text-text-dim">{body}</span>
            </Link>
          </li>
        ))}
      </ul>
      <Link href="/" className="mt-8 text-xs text-text-dim underline-offset-4 hover:text-white hover:underline">Back to home</Link>
    </div>
  );
}
