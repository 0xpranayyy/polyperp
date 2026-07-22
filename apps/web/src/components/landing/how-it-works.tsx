'use client';

import { Wallet, ArrowDownToLine, TrendingUp } from 'lucide-react';
import { Reveal } from './reveal';

const STEPS = [
  {
    icon: Wallet,
    title: 'Connect',
    desc: 'Link your wallet. No signup wall — browse markets freely.',
  },
  {
    icon: ArrowDownToLine,
    title: 'Fund',
    desc: 'Deposit pUSD on Polygon. Minimum 10 pUSD to trade.',
  },
  {
    icon: TrendingUp,
    title: 'Trade',
    desc: 'Long or short with limit and market orders on the CLOB.',
  },
];

export function HowItWorks() {
  return (
    <section className="relative border-y border-border/60 overflow-hidden">
      <div className="absolute inset-0 bg-gradient-to-b from-brand/[0.02] to-transparent pointer-events-none" />
      <div className="relative max-w-[1400px] mx-auto px-4 sm:px-6 py-16 sm:py-24">
        <Reveal>
          <p className="text-[10px] uppercase tracking-[0.25em] text-text-dim mb-3 text-center">How it works</p>
          <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-center mb-12 sm:mb-16">
            Three steps to your first trade
          </h2>
        </Reveal>

        <div className="grid md:grid-cols-3 gap-4 sm:gap-6">
          {STEPS.map((step, i) => (
            <Reveal key={step.title} delay={i * 100}>
              <div className="relative glass gradient-border rounded-2xl p-6 sm:p-8 h-full text-center md:text-left">
                <div className="w-11 h-11 rounded-xl bg-brand/10 border border-brand/20 flex items-center justify-center mx-auto md:mx-0 mb-4">
                  <step.icon size={20} className="text-brand" />
                </div>
                <p className="text-[10px] uppercase tracking-wider text-text-dim mb-1">Step {i + 1}</p>
                <h3 className="text-lg font-semibold mb-2">{step.title}</h3>
                <p className="text-sm text-text-muted leading-relaxed">{step.desc}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
