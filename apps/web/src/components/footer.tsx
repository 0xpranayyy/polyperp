import Link from 'next/link';
import { BRAND } from '@/lib/brand';
import { DEFAULT_TRADE_HREF } from '@/lib/config';
import { BrandMark } from '@/components/brand/logo';

const PRODUCT = [
  { label: 'The Terminal', href: DEFAULT_TRADE_HREF },
  { label: 'Browse markets', href: '/markets' },
  { label: 'Settings', href: '/settings' },
];
const LEGAL = [
  { label: 'Terms', href: '/legal/terms' },
  { label: 'Privacy', href: '/legal/privacy' },
  { label: 'Cookies & storage', href: '/legal/cookies' },
  { label: 'Risk disclosure', href: '/legal/risk' },
  { label: 'Fees & refunds', href: '/legal/fees' },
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

  return <footer className="border-t border-border/40 pb-8">
    <div className="max-w-[1400px] mx-auto px-4 sm:px-6 py-10 sm:py-14">
      <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-10">
        <div><BrandMark size="md" className="mb-4" /><p className="text-sm text-text-muted leading-relaxed max-w-xs">{BRAND.description}</p></div>
        <div className="flex gap-16 sm:gap-20">
          <div><p className="text-micro uppercase tracking-eyebrow text-text-dim mb-3">Product</p><ul className="space-y-2">{PRODUCT.map((link) => <li key={link.href}><Link href={link.href} className="text-sm text-text-muted hover:text-white transition-colors">{link.label}</Link></li>)}</ul></div>
          <div><p className="text-micro uppercase tracking-eyebrow text-text-dim mb-3">Policies</p><ul className="space-y-2">{LEGAL.map((link) => <li key={link.href}><Link href={link.href} className="text-sm text-text-muted hover:text-white transition-colors">{link.label}</Link></li>)}</ul></div>
        </div>
      </div>
      <div className="mt-10 pt-6 border-t border-border/30 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs text-text-dim">
        <p>© {new Date().getFullYear()} {BRAND.name}</p><p>Trading involves risk of loss. Powered by Polymarket Perps.</p>
      </div>
    </div>
  </footer>;
}
