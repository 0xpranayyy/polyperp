import Link from 'next/link';
import { BRAND } from '@/lib/brand';
import { DEFAULT_TRADE_HREF } from '@/lib/config';
import { BrandMark } from '@/components/brand/logo';
import { FooterMarkets } from '@/components/footer-markets';
import { getFeatureFlags } from '@/lib/feature-flags';

const PRODUCT = [
  { label: 'The Terminal', href: DEFAULT_TRADE_HREF },
  { label: 'Browse markets', href: '/markets' },
  { label: 'Settings', href: '/settings' },
  ...(getFeatureFlags().rewards ? [{ label: 'Rewards', href: '/rewards' }] : []),
];
const LEGAL = [
  { label: 'Terms', href: '/legal/terms' },
  { label: 'Privacy', href: '/legal/privacy' },
  { label: 'Cookies & storage', href: '/legal/cookies' },
  { label: 'Risk disclosure', href: '/legal/risk' },
  { label: 'Fees & refunds', href: '/legal/fees' },
  ...(getFeatureFlags().rewards ? [{ label: 'Rewards terms', href: '/legal/rewards' }] : []),
];

export function Footer({ variant = 'full' }: { variant?: 'full' | 'minimal' }) {
  if (variant === 'minimal') return <footer className="border-t border-border/50 px-4 py-5 text-xs text-text-dim">
    <div className="max-w-[1600px] mx-auto flex flex-wrap items-center gap-x-4 gap-y-2">
      <span>© {new Date().getFullYear()} {BRAND.name}</span>
      <Link href="/legal/terms" className="hover:text-white">Terms</Link>
      <Link href="/legal/privacy" className="hover:text-white">Privacy</Link>
      <span className="ml-auto">v{process.env.NEXT_PUBLIC_APP_VERSION || '0.1.0'}</span>
    </div>
  </footer>;

  return <footer className="relative isolate overflow-hidden border-t border-white/[0.07] bg-[radial-gradient(ellipse_at_8%_0%,rgba(201,255,51,0.08),transparent_34%),radial-gradient(ellipse_at_92%_8%,rgba(111,92,255,0.08),transparent_32%),linear-gradient(145deg,#171a14_0%,#11130f_48%,#151411_100%)] pb-6">
    <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-px bg-gradient-to-r from-transparent via-brand/40 to-transparent" />
    <div className="max-w-[1400px] mx-auto px-4 sm:px-6 py-10 sm:py-14">
      <FooterMarkets />
      <div className="grid gap-8 rounded-[1.75rem] border border-white/[0.08] bg-white/[0.025] p-6 shadow-[0_24px_80px_-64px_rgba(201,255,51,0.28)] backdrop-blur-sm sm:p-8 md:grid-cols-[minmax(0,1fr)_auto] md:gap-12">
        <div className="max-w-sm">
          <BrandMark size="md" className="mb-4" />
          <p className="text-sm leading-relaxed text-white/65">{BRAND.description}</p>
          <span className="mt-5 inline-flex items-center gap-2 rounded-full border border-brand/20 bg-brand/[0.07] px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-brand/90">
            <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-brand shadow-[0_0_10px_rgba(201,255,51,0.7)]" />
            Perpetual markets
          </span>
        </div>
        <div className="grid grid-cols-2 gap-x-10 gap-y-8 sm:gap-x-16">
          <div><p className="mb-4 text-[10px] font-semibold uppercase tracking-[0.18em] text-brand/75">Product</p><ul className="space-y-3">{PRODUCT.map((link) => <li key={link.href}><Link href={link.href} className="text-sm text-white/65 transition-colors hover:text-brand">{link.label}</Link></li>)}</ul></div>
          <div><p className="mb-4 text-[10px] font-semibold uppercase tracking-[0.18em] text-violet-300/80">Policies</p><ul className="space-y-3">{LEGAL.map((link) => <li key={link.href}><Link href={link.href} className="text-sm text-white/65 transition-colors hover:text-white">{link.label}</Link></li>)}</ul></div>
        </div>
      </div>
      <div className="mt-5 flex flex-col gap-3 rounded-2xl border border-white/[0.06] bg-black/10 px-5 py-4 text-xs text-white/45 sm:flex-row sm:items-center sm:justify-between">
        <p>© {new Date().getFullYear()} {BRAND.name}</p><p>Trading involves risk of loss. Powered by Polymarket Perps.</p>
      </div>
    </div>
  </footer>;
}
