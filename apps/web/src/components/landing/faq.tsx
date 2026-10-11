'use client';

import { useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { ArrowRight } from 'lucide-react';
import { Reveal } from './reveal';

const FAQ = [
  {
    q: 'How do I connect?',
    a: 'Connect your wallet from the header. PerpsX opens a trading session with your Polymarket account: you sign once, and the session stays valid for 24 hours. You can revoke it at any time.',
  },
  {
    q: 'Does PerpsX hold my funds?',
    a: 'No. Your pUSD collateral sits in your Polymarket Perps account, and PerpsX never sees your private key. PerpsX builds the orders; Polymarket Perps matches, margins and settles them.',
  },
  {
    q: 'What can I use as collateral?',
    a: 'pUSD. The Wallet page shows your pUSD balance in your Polymarket wallet and the minimum deposit, which is currently 10 pUSD.',
  },
  {
    q: 'Which markets can I trade?',
    a: 'Every perpetual listed on Polymarket Perps: crypto, single stocks, indices and commodities. Perpetuals trade continuously and never expire.',
  },
  {
    q: 'How is funding paid?',
    a: 'Funding moves between longs and shorts at each market’s funding interval, based on the perpetual price relative to the index. The terminal shows the current rate and a countdown to the next payment.',
  },
  {
    q: 'When am I liquidated?',
    a: 'When your equity falls below the maintenance margin your positions require. Requirements vary by market and size. The ticket shows the liquidation price before you submit, and open positions show how far the mark is from it.',
  },
  {
    q: 'What does it cost?',
    a: 'Polymarket Perps charges maker and taker fees, tiered by your trailing 30-day volume. PerpsX currently adds no fee of its own. Each fill in your history shows the fee you paid.',
  },
];

export function LandingFaq() {
  const [open, setOpen] = useState<number | null>(0);

  return (
    <section id="faq" aria-labelledby="faq-title" className="border-t border-white/[0.06]">
      <div className="mx-auto grid max-w-[1240px] grid-cols-1 gap-12 px-4 py-24 sm:px-8 sm:py-32 lg:grid-cols-[360px_minmax(0,1fr)] lg:gap-20">
        <Reveal instant>
          <div className="lg:sticky lg:top-28">
            <h2 id="faq-title" className="text-[2.1rem] font-semibold leading-[1.08] tracking-[-0.035em] sm:text-[2.9rem]">Questions</h2>
            <p className="mt-5 max-w-[340px] text-[16px] leading-relaxed text-white/55">
              The short answers. The documentation covers margin, funding and every message the app shows.
            </p>
            <Link href="/docs" className="group mt-7 inline-flex items-center gap-1.5 text-[15px] font-medium text-white/80 transition-colors hover:text-white focus-ring rounded-sm">
              Read the documentation<ArrowRight aria-hidden="true" size={15} className="transition-transform group-hover:translate-x-0.5" />
            </Link>
          </div>
        </Reveal>

        <ul className="border-t border-white/[0.1]">
          {FAQ.map((item, i) => {
            const isOpen = open === i;
            return (
              <li key={item.q} className="border-b border-white/[0.1]">
                <h3>
                  <button
                    type="button"
                    id={`faq-q-${i}`}
                    aria-expanded={isOpen}
                    aria-controls={`faq-a-${i}`}
                    onClick={() => setOpen(isOpen ? null : i)}
                    className="group flex w-full items-center justify-between gap-6 py-6 text-left focus-ring rounded-sm"
                  >
                    <span className={clsx('text-[17px] font-medium tracking-[-0.01em] transition-colors sm:text-[18px]',
                      isOpen ? 'text-white' : 'text-white/80 group-hover:text-white')}>
                      {item.q}
                    </span>
                    {/* Plus that turns into a cross. */}
                    <span aria-hidden className={clsx('relative h-7 w-7 shrink-0 rounded-full border transition-colors duration-300',
                      isOpen ? 'border-white/30 bg-white/[0.06]' : 'border-white/[0.14] group-hover:border-white/30')}>
                      <span className="absolute left-1/2 top-1/2 h-px w-3 -translate-x-1/2 -translate-y-1/2 bg-white" />
                      <span className={clsx('absolute left-1/2 top-1/2 h-3 w-px -translate-x-1/2 -translate-y-1/2 bg-white transition-transform duration-300',
                        isOpen && 'rotate-90 scale-y-0')} />
                    </span>
                  </button>
                </h3>
                {/* grid-rows 0fr → 1fr animates to the content's real height. */}
                <div
                  id={`faq-a-${i}`}
                  role="region"
                  aria-labelledby={`faq-q-${i}`}
                  className={clsx('grid transition-[grid-template-rows,opacity] duration-300 ease-out',
                    isOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0')}
                >
                  <div className="overflow-hidden" inert={!isOpen}>
                    <p className="max-w-[640px] pb-7 pr-12 text-[15.5px] leading-relaxed text-white/55">{item.a}</p>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
