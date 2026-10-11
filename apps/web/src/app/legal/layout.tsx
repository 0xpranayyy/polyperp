import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: { default: 'Legal', template: '%s | PerpsX' },
  description: 'PerpsX policies, risk disclosures, and fees.',
};

const sections = [
  { href: '/legal/privacy', label: 'Privacy' },
  { href: '/legal/terms', label: 'Terms' },
  { href: '/legal/cookies', label: 'Cookies & storage' },
  { href: '/legal/risk', label: 'Risk disclosure' },
  { href: '/legal/fees', label: 'Fees & refunds' },
  { href: '/legal/rewards', label: 'Rewards terms' },
];

export default function LegalLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="max-w-[1040px] mx-auto px-4 py-10 sm:py-14">
      <nav aria-label="Legal pages" className="flex flex-wrap gap-x-5 gap-y-2 mb-8 text-xs text-text-muted">
        {sections.map((item) => <Link key={item.href} href={item.href} className="hover:text-white underline-offset-4 hover:underline">{item.label}</Link>)}
      </nav>
      {children}
    </div>
  );
}
