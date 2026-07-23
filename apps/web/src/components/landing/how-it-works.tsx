'use client';

import { Wallet, ArrowDownToLine, TrendingUp } from 'lucide-react';
import { Reveal } from './reveal';

const STEPS = [
  {
    icon: Wallet,
    title: 'Connect',
    desc: 'Link your wallet with Privy. Browse markets instantly — no signup wall.',
  },
  {
    icon: ArrowDownToLine,
    title: 'Fund',
    desc: 'Deposit pUSD on Polygon. Gasless when configured. Minimum 10 pUSD to trade.',
  },
  {
    icon: TrendingUp,
    title: 'Trade',
    desc: 'Long or short with limit and market orders on the Polymarket CLOB.',
  },
];

export function HowItWorks() {
  return (
    <section className="relative border-y border-border/60 overflow-hidden">
      <div className="absolute inset-0 bg-gradient-to-b from-brand/[0.03] via-transparent to-transparent pointer-events-none" />
      <div className="relative max-w-[1400px] mx-auto px-4 sm:px-6 py-14 sm:py-28">
        <Reveal instant>
          <p className="landing-section-label mb-3 text-center">How it works</p>
          <h2 className="text-2xl sm:text-4xl font-semibold tracking-[-0.03em] text-center mb-3 sm:mb-4">
            Three steps to your first trade
          </h2>
          <p className="text-text-muted text-center max-w-md mx-auto mb-10 sm:mb-16 text-sm sm:text-base px-2">
            From wallet connect to live positions in minutes.
          </p>
        </Reveal>

        <div className="relative grid md:grid-cols-3 gap-3 sm:gap-6">
          <div
            className="hidden md:block absolute top-[2.75rem] left-[16.666%] right-[16.666%] h-px bg-gradient-to-r from-transparent via-border to-transparent"
            aria-hidden
          />
          {STEPS.map((step, i) => (
            <Reveal key={step.title} delay={i * 60} instant={i === 0}>
              <div className="relative glass gradient-border rounded-xl sm:rounded-2xl p-5 sm:p-8 h-full text-center md:text-left hover:bg-white/[0.02] transition-colors">
                <div className="relative z-10 w-12 h-12 rounded-2xl bg-gradient-to-br from-brand/20 to-brand/5 border border-brand/25 flex items-center justify-center mx-auto md:mx-0 mb-5 shadow-[0_0_24px_-8px_rgba(201,255,51,0.4)]">
                  <step.icon size={22} className="text-brand" />
                </div>
                <p className="text-[10px] uppercase tracking-[0.2em] text-brand/80 mb-2">Step {i + 1}</p>
                <h3 className="text-xl font-semibold mb-2 tracking-tight">{step.title}</h3>
                <p className="text-sm text-text-muted leading-relaxed">{step.desc}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
