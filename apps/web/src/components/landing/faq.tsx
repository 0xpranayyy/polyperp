'use client';

import { useState } from 'react';
import clsx from 'clsx';
import { ChevronDown } from 'lucide-react';
import { Reveal } from './reveal';

const FAQ = [
  { q: 'How do I connect?', a: 'Use Connect in the header. Your wallet opens a trading session automatically.' },
  { q: 'What collateral?', a: 'pUSD on Polygon. Minimum deposit is 10 pUSD from Wallet.' },
  { q: 'What markets?', a: 'Crypto, indices, equities, and commodities.' },
  { q: 'Funding?', a: 'Rates and countdown are shown on each market. Settled every 8 hours.' },
  { q: 'Liquidation?', a: 'Positions are liquidated when margin falls below maintenance.' },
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
                  <button
                    type="button"
                    onClick={() => setOpen(open === i ? null : i)}
                    className="w-full flex items-center justify-between gap-3 sm:gap-4 px-4 sm:px-5 py-3.5 sm:py-4 text-left hover:bg-surface-2/50 transition-colors"
                  >
                    <span className="text-xs sm:text-sm font-medium pr-2">{item.q}</span>
                    <ChevronDown
                      size={16}
                      className={clsx(
                        'shrink-0 text-text-dim transition-transform duration-300',
                        open === i && 'rotate-180',
                      )}
                    />
                  </button>
                  <div
                    className={clsx(
                      'overflow-hidden transition-all duration-300 ease-out',
                      open === i ? 'max-h-56 opacity-100' : 'max-h-0 opacity-0',
                    )}
                  >
                    <p className="px-5 pb-4 text-sm text-text-muted leading-relaxed">{item.a}</p>
                  </div>
                </div>
              </Reveal>
            ))}
        </div>
      </div>
    </section>
  );
}
