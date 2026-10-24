import Link from 'next/link';
import { BRAND } from '@/lib/brand';
import { DEFAULT_TRADE_HREF } from '@/lib/config';
import { BrandMark } from '@/components/brand/logo';
import { FeedStatusPill } from '@/components/feed-status-pill';
import { FooterWordmark } from '@/components/footer-wordmark';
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
  { label: 'Whitepaper', href: '/whitepaper' },
  { label: 'Status', href: '/status' },
];
const LEGAL = [
  { label: 'Terms', href: '/legal/terms' },
  { label: 'Privacy', href: '/legal/privacy' },
  { label: 'Cookies & storage', href: '/legal/cookies' },
  { label: 'Fees & refunds', href: '/legal/fees' },
  ...(getFeatureFlags().rewards ? [{ label: 'Rewards terms', href: '/legal/rewards' }] : []),
];

function LinkColumn({ title, links }: { title: string; links: { label: string; href: string }[] }) {
  return (
    <div>
      <p className="mb-4 text-[13px] text-white/55">{title}</p>
      <ul className="space-y-3">
        {links.map((link) => (
          <li key={link.href + link.label}>
            <Link href={link.href} className="text-[14px] text-white/70 transition-colors hover:text-white">
              {link.label}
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
        <div className="max-w-[1600px] mx-auto flex flex-wrap items-center gap-x-5 gap-y-2">
          <span className="text-white/50">© {new Date().getFullYear()} {BRAND.name}</span>
          <Link href="/legal/terms" className="hover:text-white transition-colors">Terms</Link>
          <Link href="/legal/privacy" className="hover:text-white transition-colors">Privacy</Link>
          <Link href="/legal/risk" className="hover:text-white transition-colors">Risk</Link>
          <Link href="/docs" className="hover:text-white transition-colors">Docs</Link>
          <span className="ml-auto inline-flex items-center gap-2">
            <FeedStatusPill />
            <span className="hidden sm:inline text-white/55">Powered by Polymarket Perps</span>
            <span className="font-mono text-[10px] text-white/50">v{process.env.NEXT_PUBLIC_APP_VERSION || '0.1.0'}</span>
          </span>
        </div>
      </footer>
    );
  }

  return (
    <footer className="border-t border-white/[0.07]">
      <div className="mx-auto max-w-[1240px] overflow-hidden px-4 pb-[env(safe-area-inset-bottom)] pt-16 sm:px-8">
        <div className="grid grid-cols-2 gap-x-8 gap-y-12 sm:grid-cols-3 md:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))]">
          <div className="col-span-2 max-w-[320px] sm:col-span-3 md:col-span-1">
            <BrandMark size="md" />
            <p className="mt-4 text-[14px] leading-relaxed text-white/50">{BRAND.description}</p>
            <FeedStatusPill className="mt-6" />
          </div>
          <LinkColumn title="Product" links={PRODUCT} />
          <LinkColumn title="Learn" links={LEARN} />
          <LinkColumn title="Policies" links={LEGAL} />
        </div>

        <div className="mt-16 flex flex-col gap-3 border-t border-white/[0.07] pt-6 text-[12.5px] text-white/55 sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} {BRAND.name}. Trading perpetuals involves substantial risk of loss.</p>
          <p className="inline-flex items-center gap-2">
            Powered by Polymarket Perps
            <span className="font-mono text-[11px] text-white/50">v{process.env.NEXT_PUBLIC_APP_VERSION || '0.1.0'}</span>
          </p>
        </div>

        <FooterWordmark />
      </div>
    </footer>
  );
}
