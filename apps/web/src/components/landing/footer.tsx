import Link from 'next/link';
import { DEFAULT_TRADE_HREF } from '@/lib/config';

const LINKS = {
  Product: [
    { label: 'Markets', href: '/markets' },
    { label: 'Trade', href: DEFAULT_TRADE_HREF },
    { label: 'Portfolio', href: '/portfolio' },
    { label: 'History', href: '/history' },
    { label: 'Wallet', href: '/wallet' },
  ],
  Legal: [
    { label: 'Terms of Use', href: '/legal/terms' },
    { label: 'Privacy Policy', href: '/legal/privacy' },
    { label: 'Settings', href: '/settings' },
  ],
};

export function LandingFooter() {
  return (
    <footer className="border-t border-border/60 bg-surface/30">
      <div className="max-w-[1400px] mx-auto px-4 sm:px-6 py-12 sm:py-16">
        <div className="grid grid-cols-2 md:grid-cols-[1.5fr_1fr_1fr] gap-8 sm:gap-12 mb-10 sm:mb-16">
          <div className="col-span-2 md:col-span-1">
            <Link href="/" className="flex items-center gap-2.5 mb-4">
              <div className="w-8 h-8 rounded-full bg-white flex items-center justify-center">
                <span className="text-black text-xs font-bold">X</span>
              </div>
              <span className="font-semibold tracking-tight">PerpsX</span>
            </Link>
            <p className="text-sm text-text-muted leading-relaxed max-w-xs">
              Polymarket Perps on Polygon mainnet — live crypto, equity, index, and commodity perpetuals.
            </p>
          </div>

          {Object.entries(LINKS).map(([title, links]) => (
            <div key={title}>
              <p className="text-[10px] uppercase tracking-[0.2em] text-text-dim mb-4">{title}</p>
              <ul className="space-y-2.5">
                {links.map((link) => (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      className="text-sm text-text-muted hover:text-white transition-colors"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pt-8 border-t border-border/40">
          <p className="text-xs text-text-dim">
            © {new Date().getFullYear()} PerpsX
          </p>
          <div className="flex flex-wrap gap-4 text-xs text-text-dim">
            <Link href="/legal/terms" className="hover:text-white">Terms</Link>
            <Link href="/legal/privacy" className="hover:text-white">Privacy</Link>
            <span>Perpetual futures involve risk of loss.</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
