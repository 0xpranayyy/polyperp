'use client';

import { useState } from 'react';
import clsx from 'clsx';
import { ChevronDown } from 'lucide-react';
import { Reveal } from './reveal';

const FAQ = [
  {
    q: 'How do I sign in?',
    a: 'Connect a wallet with Privy on Polygon mainnet. The app opens a Polymarket Perps session via the official SDK — proxy credentials are stored locally for trading.',
  },
  {
    q: 'What collateral is used?',
    a: 'Polymarket Perps uses pUSD on Polygon (chainId 137). Deposit at least 10 pUSD from the Wallet page.',
  },
  {
    q: 'What markets are available?',
    a: 'Live instruments from api.perpetuals.polymarket.com — crypto (BTC-USD, ETH-USD, SOL-USD), indices, equities, and commodities.',
  },
  {
    q: 'How does funding work?',
    a: `Funding rates come from Polymarket Perps mainnet. Rates and next funding time are shown per market from live tickers.`,
  },
  {
    q: 'What API is used?',
    a: 'Production Polymarket Perps REST (api.perpetuals.polymarket.com) and WebSocket (ws.perpetuals.polymarket.com). Set NEXT_PUBLIC_USE_LOCAL_API=true only for local dev.',
  },
  {
    q: 'What happens on liquidation?',
    a: 'Liquidations are handled by Polymarket Perps on mainnet according to their margin and risk engine.',
  },
];

export function LandingFaq() {
  const [open, setOpen] = useState<number | null>(0);

  return (
    <section className="relative border-t border-border/60">
      <div className="max-w-[1400px] mx-auto px-4 sm:px-6 py-16 sm:py-24 md:py-32">
        <div className="grid lg:grid-cols-[1fr_1.2fr] gap-10 sm:gap-16">
          <Reveal>
            <h2 className="text-2xl sm:text-3xl md:text-4xl font-semibold tracking-tight mb-3 sm:mb-4">
              FAQ
            </h2>
            <p className="text-sm sm:text-base text-text-muted leading-relaxed max-w-md">
              How the app handles auth, margin, funding, and the API.
            </p>
          </Reveal>

          <div className="space-y-2">
            {FAQ.map((item, i) => (
              <Reveal key={item.q} delay={i * 50}>
                <div className="border border-border/60 rounded-xl overflow-hidden bg-surface/40 hover:border-border-hover transition-colors">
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
      </div>
    </section>
  );
}
