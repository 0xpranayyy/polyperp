import Link from 'next/link';
import { ArrowRight, KeyRound, Landmark, Wallet } from 'lucide-react';

const POINTS = [
  { icon: Landmark, title: 'Execution on Polymarket Perps', body: 'Matching, margin, funding and liquidation run on Polymarket. PerpsX is the interface.' },
  { icon: KeyRound, title: 'You sign every session', body: 'Your wallet signs a trading session that expires after 7 days and can be revoked at any time.' },
  { icon: Wallet, title: 'PerpsX never holds your funds', body: 'Collateral sits in your Polymarket Perps account. PerpsX never sees your private key.' },
];

export function TrustBand() {
  return (
    <section aria-labelledby="trust-title" className="relative">
      <div className="mx-auto max-w-[1280px] px-4 py-16 sm:px-6 sm:py-20">
        <div className="surface-card relative overflow-hidden rounded-[1.75rem] border border-border p-6 sm:p-10">
          <div className="relative mb-8 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <h2 id="trust-title" className="max-w-lg text-2xl font-semibold tracking-[-0.02em] sm:text-3xl">How PerpsX fits together</h2>
            <div className="flex flex-wrap gap-4 text-sm">
              <Link href="/docs/introduction" className="inline-flex items-center gap-1.5 text-text-muted transition-colors hover:text-white">Read the docs<ArrowRight aria-hidden="true" size={14} /></Link>
              <Link href="/legal/risk" className="inline-flex items-center gap-1.5 text-text-muted transition-colors hover:text-white">Risk disclosure<ArrowRight aria-hidden="true" size={14} /></Link>
            </div>
          </div>
          <ul className="relative grid gap-6 md:grid-cols-3">
            {POINTS.map(({ icon: Icon, title, body }) => (
              <li key={title} className="flex gap-4">
                <Icon aria-hidden="true" size={18} className="mt-0.5 shrink-0 text-text-dim" />
                <div>
                  <h3 className="text-sm font-semibold">{title}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-text-muted">{body}</p>
                </div>
              </li>
            ))}
          </ul>
          <p className="relative mt-8 border-t border-white/[0.06] pt-5 text-xs text-text-dim">
            Perpetual futures are leveraged and can result in losses greater than you expect, including liquidation.
          </p>
        </div>
      </div>
    </section>
  );
}
