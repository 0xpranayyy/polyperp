import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { BRAND } from '@/lib/brand';
import { DEFAULT_TRADE_HREF } from '@/lib/config';
import { BrandMark } from '@/components/brand/logo';
import { FooterMarkets } from '@/components/footer-markets';
import { FooterCandles, FooterWaves } from '@/components/footer-art';
import { FeedStatusPill } from '@/components/feed-status-pill';
import { getFeatureFlags } from '@/lib/feature-flags';

const PRODUCT = [
  { label: 'The Terminal', href: DEFAULT_TRADE_HREF },
  { label: 'Browse markets', href: '/markets' },
  ...(getFeatureFlags().rewards ? [{ label: 'Rewards', href: '/rewards' }] : []),
  { label: 'Settings', href: '/settings' },
];
const LEARN = [
  { label: 'Documentation', href: '/docs' },
  { label: 'Quickstart', href: '/docs/quickstart' },
  { label: 'Features', href: '/#features' },
  { label: 'FAQ', href: '/#faq' },
  { label: 'Fees', href: '/legal/fees' },
  { label: 'Risk disclosure', href: '/legal/risk' },
];
const LEGAL = [
  { label: 'Terms', href: '/legal/terms' },
  { label: 'Privacy', href: '/legal/privacy' },
  { label: 'Cookies & storage', href: '/legal/cookies' },
  { label: 'Fees & refunds', href: '/legal/fees' },
  ...(getFeatureFlags().rewards ? [{ label: 'Rewards terms', href: '/legal/rewards' }] : []),
];

function LinkColumn({ title, links, accent }: { title: string; links: { label: string; href: string }[]; accent: string }) {
  return (
    <div>
      <p className={`mb-4 text-[10px] font-semibold uppercase tracking-[0.18em] ${accent}`}>{title}</p>
      <ul className="space-y-2.5">
        {links.map((link) => (
          <li key={link.href + link.label}>
            <Link href={link.href} className="group inline-flex items-center gap-1 text-sm text-white/60 transition-colors hover:text-white">
              {link.label}
              <ArrowUpRight aria-hidden="true" size={12} className="opacity-0 -translate-x-1 transition-all group-hover:opacity-60 group-hover:translate-x-0" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Footer({ variant = 'full' }: { variant?: 'full' | 'minimal' }) {
  if (variant === 'minimal') {
    return (
      <footer className="relative border-t border-white/[0.06] px-4 py-5 text-xs text-text-dim">
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand/25 to-transparent" />
        <div className="max-w-[1600px] mx-auto flex flex-wrap items-center gap-x-5 gap-y-2">
          <span className="text-white/50">© {new Date().getFullYear()} {BRAND.name}</span>
          <Link href="/legal/terms" className="hover:text-white transition-colors">Terms</Link>
          <Link href="/legal/privacy" className="hover:text-white transition-colors">Privacy</Link>
          <Link href="/legal/risk" className="hover:text-white transition-colors">Risk</Link>
          <Link href="/docs" className="hover:text-white transition-colors">Docs</Link>
          <span className="ml-auto inline-flex items-center gap-2">
            <FeedStatusPill />
            <span className="hidden sm:inline text-white/35">Powered by Polymarket Perps</span>
            <span className="rounded-full border border-white/[0.08] px-2 py-0.5 font-mono text-[10px]">v{process.env.NEXT_PUBLIC_APP_VERSION || '0.1.0'}</span>
          </span>
        </div>
      </footer>
    );
  }

  return (
    <footer className="relative isolate overflow-hidden bg-[#050605] pt-20">
      {/* Backdrop: brand glows, a faint grid, and the drifting waves along the top edge. */}
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
        <div className="absolute -top-40 left-[10%] h-[28rem] w-[28rem] rounded-full bg-brand/[0.07] blur-[110px]" />
        <div className="absolute top-10 right-[5%] h-[24rem] w-[24rem] rounded-full bg-[#7c6cff]/[0.08] blur-[110px]" />
        <div className="footer-grid absolute inset-0" />
      </div>
      <FooterWaves className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-28 overflow-hidden" />
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand/50 to-transparent" />

      <div className="max-w-[1400px] mx-auto px-4 sm:px-6 pb-6">
        {/* Closing call to action over a scrolling candlestick band. */}
        <section aria-labelledby="footer-cta" className="relative overflow-hidden rounded-[1.75rem] border border-white/[0.08] bg-gradient-to-br from-white/[0.05] via-white/[0.02] to-transparent mb-10">
          <FooterCandles className="pointer-events-none absolute inset-x-0 bottom-0 h-[120px] overflow-hidden opacity-80 [mask-image:linear-gradient(to_top,#000_35%,transparent),linear-gradient(to_right,transparent,#000_15%,#000_85%,transparent)] [mask-composite:intersect]" />
          <div className="relative grid gap-6 p-6 pb-32 sm:p-10 sm:pb-36 md:grid-cols-[1fr_auto] md:items-end">
            <div className="max-w-xl">
              <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-brand/80 mb-3">Perpetual markets</p>
              <h2 id="footer-cta" className="text-2xl sm:text-4xl font-semibold tracking-[var(--tracking-display)] leading-tight">
                Crypto, stocks, indices and commodities.{' '}
                <span className="text-white/45">One terminal.</span>
              </h2>
              <p className="mt-3 text-sm text-white/55 max-w-md">
                Execution, margin and funding run on Polymarket Perps. PerpsX is the interface, and every order is signed by your wallet session.
              </p>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <Link href={DEFAULT_TRADE_HREF}
                className="group inline-flex items-center gap-1.5 h-11 px-5 rounded-full bg-brand text-black text-sm font-semibold shadow-[0_0_32px_rgba(201,255,51,0.3)] hover:shadow-[0_0_44px_rgba(201,255,51,0.45)] transition-shadow focus-ring">
                Launch app
                <ArrowUpRight aria-hidden="true" size={16} className="transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </Link>
              <Link href="/markets"
                className="inline-flex items-center h-11 px-5 rounded-full border border-white/[0.14] text-sm font-medium text-white hover:bg-white/[0.06] transition-colors focus-ring">
                Explore markets
              </Link>
            </div>
          </div>
        </section>

        <FooterMarkets />

        <div className="grid grid-cols-2 gap-x-8 gap-y-10 border-t border-white/[0.07] pt-10 sm:grid-cols-3 md:grid-cols-[minmax(0,1.2fr)_repeat(3,auto)] md:gap-14">
          <div className="col-span-2 max-w-sm sm:col-span-3 md:col-span-1">
            <BrandMark size="md" className="mb-4" />
            <p className="text-sm leading-relaxed text-white/55">{BRAND.description}</p>
          </div>
          <LinkColumn title="Product" links={PRODUCT} accent="text-brand/75" />
          <LinkColumn title="Learn" links={LEARN} accent="text-sky-300/75" />
          <LinkColumn title="Policies" links={LEGAL} accent="text-violet-300/80" />
        </div>

        <div className="mt-10 flex flex-col gap-3 border-t border-white/[0.06] pt-5 text-xs text-white/40 sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} {BRAND.name}. Trading perpetuals involves substantial risk of loss.</p>
          <p className="inline-flex items-center gap-2">
            Powered by Polymarket Perps
            <span className="rounded-full border border-white/[0.08] px-2 py-0.5 font-mono text-[10px]">v{process.env.NEXT_PUBLIC_APP_VERSION || '0.1.0'}</span>
          </p>
        </div>
      </div>

      {/* Oversized outlined wordmark, cropped by the footer edge. */}
      <p aria-hidden className="footer-wordmark pointer-events-none select-none text-center font-semibold leading-[0.8] tracking-[-0.06em] text-[22vw] -mb-[4vw]">
        {BRAND.name}
      </p>
    </footer>
  );
}
