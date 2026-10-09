'use client';

import { Reveal } from './reveal';

const STEPS = [
  {
    title: 'Connect',
    desc: 'Connect a wallet to authenticate a Perps session. You can browse markets before connecting.',
  },
  {
    title: 'Fund',
    desc: 'Add pUSD from the connected Polymarket wallet. The Wallet page shows the current deposit minimum before submission.',
  },
  {
    title: 'Trade',
    desc: 'Choose a listed contract, review its trading limits and margin requirements, then submit a market or limit order.',
  },
];

export function HowItWorks() {
  return (
    <section aria-labelledby="how-title" className="relative border-t border-white/[0.06]">
      <div className="relative mx-auto max-w-[1280px] px-4 py-16 sm:px-6 sm:py-24">
        <Reveal instant>
          <h2 id="how-title" className="mb-3 text-3xl font-semibold tracking-[-0.03em] sm:text-[2.75rem] sm:leading-[1.08]">
            From wallet to first position
          </h2>
          <p className="mb-12 max-w-md text-text-muted">
            Browse first. Connect a wallet and add collateral when you’re ready to trade.
          </p>
        </Reveal>

        <ol className="grid grid-cols-1 gap-10 md:grid-cols-3 md:gap-8">
          {STEPS.map((step, i) => (
            <li key={step.title}>
              <Reveal instant={i === 0}>
                <div className="border-t border-white/[0.1] pt-5">
                  <p className="mb-4 font-data text-sm tabular-nums text-text-dim">{String(i + 1).padStart(2, '0')}</p>
                  <h3 className="mb-2 text-lg font-semibold tracking-tight">{step.title}</h3>
                  <p className="text-sm leading-relaxed text-text-muted">{step.desc}</p>
                </div>
              </Reveal>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
