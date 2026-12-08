import Link from 'next/link';
import { BRAND } from '@/lib/brand';
import { DEFAULT_TRADE_HREF } from '@/lib/config';
import { BrandMark } from '@/components/brand/logo';
import { FeedStatusPill } from '@/components/feed-status-pill';
import { FooterWordmark } from '@/components/footer-wordmark';
import { getFeatureFlags } from '@/lib/feature-flags';

const PRODUCT = [
  { label: 'The Terminal', href: DEFAULT_TRADE_HREF },
  { label: 'Browse markets', href: '/' },
  ...(getFeatureFlags().rewards ? [{ label: 'Rewards', href: '/rewards' }] : []),
  { label: 'Settings', href: '/settings' },
];
const LEARN = [
  { label: 'Blog', href: '/blog' },
  { label: 'Documentation', href: '/docs' },
  { label: 'Quickstart', href: '/docs/quickstart' },
  { label: 'Features', href: '/learn#features' },
  { label: 'FAQ', href: '/learn#faq' },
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
    <div className="min-w-0">
      <p className="mb-4 text-[10px] font-semibold uppercase tracking-[0.18em] text-white/45">{title}</p>
      <ul className="space-y-2.5">
        {links.map((link) => (
          <li key={link.href + link.label}>
            <Link href={link.href} className="text-[13px] text-white/70 transition-colors hover:text-brand focus-visible:rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand">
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
    <footer className="px-footer">
      <div className="px-footer__ambient" aria-hidden="true">
        <svg className="px-footer__contours" viewBox="0 0 1440 700" preserveAspectRatio="xMidYMin slice" focusable="false">
          <defs>
            <linearGradient id="footer-contour-stroke" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#c9ff33" stopOpacity=".05" />
              <stop offset="48%" stopColor="#00e676" stopOpacity=".45" />
              <stop offset="100%" stopColor="#c9ff33" stopOpacity=".1" />
            </linearGradient>
            <radialGradient id="footer-contour-glow" cx="52%" cy="10%" r="75%">
              <stop offset="0%" stopColor="#00e676" stopOpacity=".2" />
              <stop offset="100%" stopColor="#00e676" stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect width="1440" height="700" fill="url(#footer-contour-glow)" />
          <g fill="none" stroke="url(#footer-contour-stroke)" strokeWidth="1">
            <path d="M-80 270 C120 85 240 410 430 245 S720 96 900 268 1190 400 1520 135" />
            <path d="M-80 294 C120 109 240 434 430 269 S720 120 900 292 1190 424 1520 159" />
            <path d="M-80 318 C120 133 240 458 430 293 S720 144 900 316 1190 448 1520 183" />
            <path d="M-80 342 C120 157 240 482 430 317 S720 168 900 340 1190 472 1520 207" />
            <path d="M-80 366 C120 181 240 506 430 341 S720 192 900 364 1190 496 1520 231" />
            <path d="M-80 390 C120 205 240 530 430 365 S720 216 900 388 1190 520 1520 255" />
            <path d="M-80 414 C120 229 240 554 430 389 S720 240 900 412 1190 544 1520 279" />
            <path d="M-80 438 C120 253 240 578 430 413 S720 264 900 436 1190 568 1520 303" />
          </g>
          <g fill="#c9ff33" opacity=".36">
            <circle cx="195" cy="196" r="2" /><circle cx="432" cy="268" r="2" />
            <circle cx="898" cy="291" r="2" /><circle cx="1192" cy="423" r="2" />
          </g>
        </svg>
      </div>

      <div className="relative mx-auto max-w-[1480px] px-4 pb-[env(safe-area-inset-bottom)] pt-14 sm:px-8 sm:pt-20">
        <div className="px-footer__panel grid grid-cols-2 gap-x-7 gap-y-10 rounded-[26px] p-6 sm:grid-cols-3 sm:p-8 md:grid-cols-[minmax(0,1.25fr)_repeat(3,minmax(0,0.7fr))] md:gap-x-10 md:p-10 lg:p-12">
          <div className="col-span-2 max-w-[380px] sm:col-span-3 md:col-span-1">
            <BrandMark size="md" />
            <p className="mt-4 max-w-[34ch] text-[13px] leading-relaxed text-white/65">{BRAND.description}</p>
            <FeedStatusPill className="mt-6" />
          </div>
          <LinkColumn title="Product" links={PRODUCT} />
          <LinkColumn title="Learn" links={LEARN} />
          <LinkColumn title="Policies" links={LEGAL} />
        </div>

        <div className="mt-7 flex flex-col gap-3 border-t border-white/[0.09] pt-5 text-[11px] text-white/55 sm:flex-row sm:items-center sm:justify-between">
          <p className="max-w-[72ch] leading-relaxed">© {new Date().getFullYear()} {BRAND.name}. Trading perpetuals involves substantial risk of loss.</p>
          <p className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
            Powered by Polymarket Perps
            <span className="font-mono text-[11px] text-white/50">v{process.env.NEXT_PUBLIC_APP_VERSION || '0.1.0'}</span>
          </p>
        </div>

        <div className="relative mt-9 sm:mt-12">
          <FooterWordmark />
        </div>
      </div>
    </footer>
  );
}
