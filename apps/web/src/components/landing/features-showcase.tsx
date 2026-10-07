'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BookOpen, Radio, Shield, Layers, Globe, SlidersHorizontal } from 'lucide-react';
import clsx from 'clsx';
import { Reveal } from './reveal';

const FEATURES = [
  {
    icon: BookOpen,
    title: 'Central limit order book',
    description: 'Submit market or limit orders, with reduce-only and attached TP/SL controls where supported.',
    accent: 'group-hover:text-brand',
  },
  {
    icon: Radio,
    title: 'Streaming market data',
    description: 'Streaming updates for mark and index prices, funding rates, and order-book depth.',
    accent: 'group-hover:text-green',
  },
  {
    icon: Layers,
    title: 'Cross & isolated margin',
    description: 'Use cross or isolated margin where the instrument allows it; risk depends on account equity and position size.',
    accent: 'group-hover:text-sky-400',
  },
  {
    icon: Shield,
    title: 'Wallet authentication',
    description: 'Connect a wallet to authenticate and manage a Polymarket Perps trading session.',
    accent: 'group-hover:text-violet-400',
  },
  {
    icon: Globe,
    title: 'Multi-asset coverage',
    description: 'Crypto, equities, indices, and commodities in one Terminal.',
    accent: 'group-hover:text-amber-400',
  },
  {
    icon: SlidersHorizontal,
    title: 'Order controls',
    description: 'Review instrument leverage limits and use reduce-only orders and confirm-before-submit checks.',
    accent: 'group-hover:text-brand',
  },
];

export function FeaturesShowcase() {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [activeDot, setActiveDot] = useState(0);

  const onScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const card = el.querySelector<HTMLElement>('[data-feature-card]');
    if (!card) return;
    const cardW = card.offsetWidth + 12;
    const idx = Math.round(el.scrollLeft / cardW);
    setActiveDot(Math.min(idx, FEATURES.length - 1));
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [onScroll]);

  return (
    <section id="features" className="landing-section relative border-t border-border/60 overflow-hidden">
      <div className="absolute inset-0 dot-grid opacity-[0.07]" />
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[300px] bg-brand/[0.04] blur-[100px] rounded-full pointer-events-none" />

      <div className="relative max-w-[1200px] mx-auto px-4 sm:px-6 py-16 sm:py-28">
        <Reveal instant>
          <p className="landing-section-label text-center mb-4">Features</p>
          <h2 className="text-2xl sm:text-4xl md:text-5xl font-semibold tracking-display text-center max-w-3xl mx-auto leading-[1.1]">
            Market data and order controls
          </h2>
          <p className="text-text-muted text-center max-w-xl mx-auto mt-4 mb-10 sm:mb-14 text-sm sm:text-base leading-relaxed">
            Browse contracts, check funding and limits, then choose an order type.
          </p>
        </Reveal>

        <div
          ref={scrollRef}
          className="flex md:grid md:grid-cols-3 gap-3 overflow-x-auto md:overflow-visible snap-x snap-mandatory scrollbar-none -mx-4 px-4 sm:mx-0 sm:px-0 pb-2 md:pb-0 scroll-smooth"
        >
          {FEATURES.map((f, i) => (
            <Reveal key={f.title} delay={i * 50} instant={i < 2}>
              <div
                data-feature-card
                className="landing-feature-card landing-card-shine group snap-start shrink-0 w-[272px] sm:w-[290px] md:w-auto min-h-[210px] sm:min-h-[230px] flex flex-col justify-between p-5 sm:p-6 cursor-default active:scale-[0.98] transition-transform duration-300"
              >
                <div className={clsx('transition-transform duration-500 group-hover:scale-110 group-hover:-rotate-3 origin-left', f.accent)}>
                  <f.icon size={24} className="text-brand transition-colors duration-300" strokeWidth={1.75} />
                </div>
                <div>
                  <h3 className="text-base sm:text-lg font-semibold tracking-tight mb-2 group-hover:text-white transition-colors duration-300">
                    {f.title}
                  </h3>
                  <p className="text-xs sm:text-sm text-text-muted leading-relaxed group-hover:text-text-muted/90 transition-colors">
                    {f.description}
                  </p>
                </div>
              </div>
            </Reveal>
          ))}
        </div>

        <div className="flex md:hidden justify-center gap-1.5 mt-4">
          {FEATURES.map((f, i) => (
            <button
              key={f.title}
              type="button"
              aria-label={`Feature ${i + 1}: ${f.title}`}
              onClick={() => {
                const el = scrollRef.current;
                const card = el?.querySelector<HTMLElement>('[data-feature-card]');
                if (!el || !card) return;
                el.scrollTo({ left: i * (card.offsetWidth + 12), behavior: 'smooth' });
              }}
              className={clsx(
                'h-1.5 rounded-full transition-all duration-300',
                activeDot === i ? 'w-6 bg-brand' : 'w-1.5 bg-white/20',
              )}
            />
          ))}
        </div>

        <div className="text-center mt-10 sm:mt-12">
          <Link
            href="/markets"
            className="group inline-flex items-center justify-center gap-2 min-h-[44px] px-6 text-sm font-medium rounded-full border border-border hover:border-brand/30 hover:bg-brand/[0.06] transition-all duration-300"
          >
            Explore all markets
            <span className="transition-transform duration-300 group-hover:translate-x-0.5">→</span>
          </Link>
        </div>
      </div>
    </section>
  );
}
