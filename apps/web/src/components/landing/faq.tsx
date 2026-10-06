'use client';

import { useState } from 'react';
import clsx from 'clsx';
import { ChevronDown } from 'lucide-react';
import { Reveal } from './reveal';

const FAQ = [
  {
    q: 'How do I connect?',
    a: 'Connect your wallet from the header. PerpsX opens a trading session with your '
      + 'Polymarket account automatically — you sign once, and that session stays valid '
      + 'for a week.',
  },
  {
    q: 'What can I use as collateral?',
    a: 'pUSD on Polygon. The minimum deposit into Perps is 10 pUSD, which you can move '
      + 'across from the Wallet page.',
  },
  {
    q: 'Which markets can I trade?',
    a: 'Crypto, equity indices, single equities, and commodities — all as perpetual '
      + 'futures that trade continuously and never expire.',
  },
  {
    q: 'How often is funding paid?',
    a: 'Every hour. Funding is a direct transfer between longs and shorts that keeps the '
      + 'perpetual price anchored to the index — Polymarket takes no cut. The current rate '
      + 'and a live countdown are shown on each market.',
  },
  {
    q: 'When am I liquidated?',
    a: 'When your account equity falls below the maintenance margin for your positions. '
      + 'Maintenance margin is half the initial margin of a position opened at the '
      + "market's maximum leverage, so trading below max leverage widens the gap between "
      + 'your entry and your liquidation price.',
  },
  {
    q: 'What does it cost?',
    a: 'Polymarket charges the trading fee — 0.04% taker and 0.0125% maker at the base '
      + 'tier, falling as your 30-day volume grows. PerpsX adds nothing on top.',
  },
];

export function LandingFaq() {
  const [open, setOpen] = useState<number | null>(0);

  return (
    <section id="faq" className="landing-section relative border-t border-border/40">
      <div className="max-w-[1400px] mx-auto px-4 sm:px-6 py-14 sm:py-24 md:py-28">
        <Reveal instant>
          <p className="landing-section-label mb-3 text-center sm:text-left">FAQ</p>
          <h2 className="text-2xl sm:text-4xl font-semibold tracking-[-0.03em] text-center sm:text-left mb-8 sm:mb-10">
            Common questions
          </h2>
        </Reveal>

        <div className="max-w-2xl mx-auto sm:mx-0 sm:max-w-none grid lg:grid-cols-1 gap-2">
            {FAQ.map((item, i) => (
              <Reveal key={item.q} delay={i * 50}>
                <div className="landing-panel overflow-hidden">
                  <h3>
                    <button
                      type="button"
                      id={`faq-q-${i}`}
                      aria-expanded={open === i}
                      aria-controls={`faq-a-${i}`}
                      onClick={() => setOpen(open === i ? null : i)}
                      className="w-full flex items-center justify-between gap-3 sm:gap-4 px-4 sm:px-5 py-3.5 sm:py-4 text-left hover:bg-surface-2/50 transition-colors focus-ring"
                    >
                      <span className="text-xs sm:text-sm font-medium pr-2">{item.q}</span>
                      <ChevronDown
                        size={16}
                        aria-hidden="true"
                        className={clsx(
                          'shrink-0 text-text-dim transition-transform duration-300',
                          open === i && 'rotate-180',
                        )}
                      />
                    </button>
                  </h3>
                  <div
                    id={`faq-a-${i}`}
                    role="region"
                    aria-labelledby={`faq-q-${i}`}
                    hidden={open !== i}
                    className={clsx(
                      'overflow-hidden transition-all duration-300 ease-out',
                      open === i ? 'max-h-72 opacity-100' : 'max-h-0 opacity-0',
                    )}
                  >
                    <p className="px-4 sm:px-5 pb-4 text-sm text-text-muted leading-relaxed">{item.a}</p>
                  </div>
                </div>
              </Reveal>
            ))}
        </div>
      </div>
    </section>
  );
}
