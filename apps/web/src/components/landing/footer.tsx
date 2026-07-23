import Link from 'next/link';
import { BRAND } from '@/lib/brand';
import { BrandMark } from '@/components/brand/logo';

const PRODUCT = [
  { label: 'Browse markets', href: '/markets' },
  { label: 'Features', href: '/#features' },
  { label: 'FAQ', href: '/#faq' },
];

const LEGAL = [
  { label: 'Terms', href: '/legal/terms' },
  { label: 'Privacy', href: '/legal/privacy' },
  { label: 'Settings', href: '/settings' },
];

export function LandingFooter() {
  return (
    <footer className="border-t border-border/40 pb-8">
      <div className="max-w-[1400px] mx-auto px-4 sm:px-6 py-10 sm:py-14">
        <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-10">
          <div>
            <BrandMark size="md" className="mb-4" />
            <p className="text-sm text-text-muted leading-relaxed max-w-xs">
              {BRAND.description}
            </p>
          </div>

          <div className="flex gap-16 sm:gap-20">
            <div>
              <p className="text-[10px] uppercase tracking-[0.2em] text-text-dim mb-3">Product</p>
              <ul className="space-y-2">
                {PRODUCT.map((link) => (
                  <li key={link.href}>
                    <Link href={link.href} className="text-sm text-text-muted hover:text-white transition-colors">
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-[0.2em] text-text-dim mb-3">Legal</p>
              <ul className="space-y-2">
                {LEGAL.map((link) => (
                  <li key={link.href}>
                    <Link href={link.href} className="text-sm text-text-muted hover:text-white transition-colors">
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>

        <div className="mt-10 pt-6 border-t border-border/30 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs text-text-dim">
          <p>© {new Date().getFullYear()} {BRAND.name}</p>
          <p>Trading involves risk of loss. Powered by Polymarket Perps.</p>
        </div>
      </div>
    </footer>
  );
}
