import type { Metadata } from 'next';
import { ArrowDownToLine, ArrowUpRight, BookOpen, LockKeyhole } from 'lucide-react';
import { pageMetadata } from '@/lib/seo';

export const metadata: Metadata = pageMetadata({
  title: 'PerpsX Product Whitepaper',
  description: 'How PerpsX works alongside Polymarket Perps, including the trading workflow, product architecture, security boundaries and current development priorities.',
  path: '/whitepaper',
});

const topics = [
  {
    title: 'The product',
    description: 'How PerpsX brings market discovery, order entry, portfolio monitoring and trade review into one trading workspace.',
  },
  {
    title: 'The venue boundary',
    description: 'What Polymarket operates, what PerpsX provides, and how orders, fills and account state relate.',
  },
  {
    title: 'Security and risk',
    description: 'Delegated session permissions, browser credential storage, recovery behavior and the limits of current analytics.',
  },
];

export default function WhitepaperPage() {
  return (
    <div className="mx-auto max-w-[1000px] px-4 py-10 sm:px-8 sm:py-16">
      <header className="max-w-3xl">
        <p className="text-xs font-medium uppercase tracking-[0.18em] text-brand">PerpsX · Product paper</p>
        <h1 className="mt-4 text-4xl font-semibold tracking-[-0.04em] text-white sm:text-5xl">A trading workspace for Polymarket Perps</h1>
        <p className="mt-5 max-w-2xl text-base leading-7 text-white/65">
          The product, how it fits around Polymarket, the current security boundaries, and the work underway to make the trading experience more reliable.
        </p>
        <div className="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-text-dim">
          <span>Version 1.1</span><span aria-hidden="true" className="text-white/25">·</span>
          <time dateTime="2026-10-21">21 October 2026</time><span aria-hidden="true" className="text-white/25">·</span>
          <span>9 pages</span>
        </div>
        <div className="mt-8 flex flex-wrap gap-3">
          <a href="/whitepaper.pdf" target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand px-4 py-2.5 text-sm font-semibold text-black transition-colors hover:bg-brand/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
            <BookOpen aria-hidden="true" size={16} /> Read the whitepaper <ArrowUpRight aria-hidden="true" size={14} />
          </a>
          <a href="/whitepaper.pdf" download="PerpsX-Product-Whitepaper.pdf" className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-white/15 bg-white/[0.03] px-4 py-2.5 text-sm font-medium text-white/85 transition-colors hover:border-white/30 hover:bg-white/[0.06] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
            <ArrowDownToLine aria-hidden="true" size={16} /> Download PDF
          </a>
        </div>
      </header>

      <section aria-labelledby="paper-covers" className="mt-14 border-t border-white/[0.08] pt-8">
        <h2 id="paper-covers" className="text-lg font-semibold text-white">Inside the paper</h2>
        <ul className="mt-5 grid gap-3 md:grid-cols-3">
          {topics.map((topic) => (
            <li key={topic.title} className="rounded-xl border border-white/[0.09] bg-white/[0.025] p-5">
              <h3 className="text-sm font-semibold text-white">{topic.title}</h3>
              <p className="mt-2 text-sm leading-6 text-white/60">{topic.description}</p>
            </li>
          ))}
        </ul>
      </section>

      <aside aria-labelledby="credential-note" className="mt-8 flex gap-3 rounded-xl border border-brand/25 bg-brand/[0.045] p-5">
        <LockKeyhole aria-hidden="true" size={18} className="mt-0.5 shrink-0 text-brand" />
        <div>
          <h2 id="credential-note" className="text-sm font-semibold text-white">Read the security section</h2>
          <p className="mt-1 text-sm leading-6 text-white/65">
            PerpsX currently stores delegated trading credentials in browser localStorage as plaintext, without application-level encryption. The whitepaper explains what that credential can authorize and the limits of session revocation.
          </p>
        </div>
      </aside>

      <p className="mt-8 text-xs leading-5 text-text-dim">
        Polymarket operates the Perps venue. Market rules, fees and API behavior can change; consult Polymarket&apos;s current documentation and account state.
      </p>
    </div>
  );
}
