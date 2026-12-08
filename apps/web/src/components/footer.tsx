'use client';

import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { BRAND } from '@/lib/brand';
import { DEFAULT_TRADE_HREF } from '@/lib/config';
import { BrandMark } from '@/components/brand/logo';
import { FeedStatusPill } from '@/components/feed-status-pill';
import { FooterWordmark } from '@/components/footer-wordmark';
import { getFeatureFlags } from '@/lib/feature-flags';
import { requestWalletAuthPrompt } from '@/lib/wallet-auth-prompt';

const PRODUCT = [
  { label: 'Markets', href: '/' },
  { label: 'Trading terminal', href: DEFAULT_TRADE_HREF },
  { label: 'Portfolio', href: '/portfolio' },
  { label: 'Wallet', href: '/wallet' },
  ...(getFeatureFlags().rewards ? [{ label: 'Rewards', href: '/rewards' }] : []),
];
const RESOURCES = [
  { label: 'Documentation', href: '/docs' },
  { label: 'Quickstart', href: '/docs/quickstart' },
  { label: 'Product guide', href: '/learn' },
  { label: 'Frequently asked questions', href: '/learn#faq' },
  { label: 'Whitepaper', href: '/whitepaper' },
  { label: 'Fees', href: '/legal/fees' },
  { label: 'Risk disclosure', href: '/legal/risk' },
  { label: 'System status', href: '/status' },
  { label: 'Blog', href: '/blog' },
];
const LEGAL = [
  { label: 'Terms of use', href: '/legal/terms' },
  { label: 'Privacy policy', href: '/legal/privacy' },
  { label: 'Cookies & storage', href: '/legal/cookies' },
  { label: 'Fee & refund policy', href: '/legal/fees' },
  { label: 'Risk disclosure', href: '/legal/risk' },
  ...(getFeatureFlags().rewards ? [{ label: 'Rewards terms', href: '/legal/rewards' }] : []),
];

function LinkColumn({ title, links }: {
  title: string;
  links: { label: string; href: string }[];
}) {
  return (
    <nav className="px-footer__column" aria-label={title}>
      <h2 className="px-footer__heading">{title}</h2>
      <ul className="px-footer__links">
        {links.map(({ label, href }) => (
          <li key={`${href}:${label}`}>
            <Link href={href} className="px-footer__link">{label}</Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function Footer({ variant = 'full' }: { variant?: 'full' | 'minimal' }) {
  if (variant === 'minimal') {
    return (
      <footer className="px-footer px-footer--minimal">
        <div className="px-footer__minimal-inner">
          <span className="px-footer__copyright">© {new Date().getFullYear()} {BRAND.name}</span>
          <nav className="px-footer__minimal-links" aria-label="Footer">
            <Link href="/legal/terms">Terms</Link>
            <Link href="/legal/privacy">Privacy</Link>
            <Link href="/legal/risk">Risk</Link>
            <Link href="/docs">Docs</Link>
          </nav>
          <span className="px-footer__minimal-status"><FeedStatusPill /></span>
        </div>
      </footer>
    );
  }

  return (
    <footer className="px-footer px-footer--full">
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
      <div className="px-footer__inner">
        <div className="px-footer__top">
          <div className="px-footer__brand-block">
            <BrandMark size="md" />
            <p className="px-footer__description">{BRAND.description}</p>
            <div className="px-footer__status"><FeedStatusPill /></div>
          </div>
          <LinkColumn title="Trade" links={PRODUCT} />
          <LinkColumn title="Explore" links={RESOURCES} />
          <LinkColumn title="Legal" links={LEGAL} />
        </div>

        <div className="px-footer__cta">
          <div>
            <p className="px-footer__cta-title">Trade on PerpsX</p>
            <p className="px-footer__cta-copy">Connect a wallet to sign in and open the terminal.</p>
          </div>
          <button type="button" onClick={requestWalletAuthPrompt} className="px-footer__cta-button">
            Connect wallet <ArrowRight aria-hidden="true" size={16} />
          </button>
        </div>

        <div className="px-footer__bottom">
          <div className="px-footer__bottom-meta">
            <span>© {new Date().getFullYear()} {BRAND.name}</span>
            <span className="px-footer__bottom-divider" aria-hidden="true" />
            <span>Powered by Polymarket Perps</span>
            <span className="px-footer__version">v{process.env.NEXT_PUBLIC_APP_VERSION || '0.1.0'}</span>
          </div>
          <p className="px-footer__risk">Perpetual futures carry a substantial risk of loss. Review the <Link href="/legal/risk">risk disclosure</Link> before trading.</p>
        </div>

        <div className="px-footer__wordmark"><FooterWordmark /></div>
      </div>
    </footer>
  );
}
