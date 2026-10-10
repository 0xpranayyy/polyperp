import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { title: 'Not available in your region', robots: { index: false } };

export default function RestrictedPage() {
  return (
    <div className="mx-auto flex max-w-[560px] flex-col items-start px-4 py-24">
      <p className="text-sm text-text-muted">Access restricted</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-[-0.02em]">Trading isn&apos;t available in your region</h1>
      <p className="mt-4 text-sm leading-relaxed text-white/75">
        Polymarket Perps, and so PerpsX trading and funding, are not offered where you are connecting from. You can still browse markets and read the docs.
      </p>
      <div className="mt-8 flex gap-3">
        <Link href="/markets" className="inline-flex h-10 items-center rounded-[var(--radius-control)] bg-white px-4 text-sm font-semibold text-black focus-ring">Browse markets</Link>
        <Link href="/legal/terms" className="inline-flex h-10 items-center rounded-[var(--radius-control)] border border-border px-4 text-sm text-text-muted hover:text-white focus-ring">Terms of Use</Link>
      </div>
    </div>
  );
}
