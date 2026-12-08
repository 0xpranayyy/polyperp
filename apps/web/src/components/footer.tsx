'use client';

import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { usePrivy } from '@privy-io/react-auth';
import { BRAND } from '@/lib/brand';
import { DEFAULT_TRADE_HREF } from '@/lib/config';
import { BrandMark } from '@/components/brand/logo';
import { FeedStatusPill } from '@/components/feed-status-pill';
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
  { label: 'Product guide & FAQs', href: '/learn#faq' },
  { label: 'Whitepaper', href: '/whitepaper' },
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
  const { authenticated, ready } = usePrivy();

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
      <div className="px-footer__inner">
        <div className="px-footer__top">
          <div className="px-footer__brand-block">
            <BrandMark size="md" className="px-footer__brand" />
            <p className="px-footer__description">{BRAND.description}</p>
            <div className="px-footer__status"><FeedStatusPill /></div>
          </div>
          <LinkColumn title="Trade" links={PRODUCT} />
          <LinkColumn title="Explore" links={RESOURCES} />
          <LinkColumn title="Legal" links={LEGAL} />
        </div>

        <div className="px-footer__cta">
          <div className="px-footer__cta-copy-block">
            <p className="px-footer__cta-title">{authenticated ? 'Your markets, ready when you are.' : 'Explore markets. Connect when you’re ready.'}</p>
            <p className="px-footer__cta-copy">{authenticated ? 'Return to the trading terminal.' : 'Browse freely. A wallet is only needed to sign in and trade.'}</p>
          </div>
          {ready && authenticated ? (
            <Link href={DEFAULT_TRADE_HREF} className="px-footer__cta-button">
              Open terminal <ArrowRight aria-hidden="true" size={16} />
            </Link>
          ) : (
            <button type="button" disabled={!ready} onClick={requestWalletAuthPrompt} className="px-footer__cta-button">
              {ready ? 'Connect wallet' : 'Loading account'} <ArrowRight aria-hidden="true" size={16} />
            </button>
          )}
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
      </div>
    </footer>
  );
}
