'use client';

import { Reveal } from './reveal';

const FEATURES = [
  { title: 'Pro order entry', body: 'Market and limit orders with GTC, IOC or FOK, post-only, reduce-only, and take-profit / stop-loss attached at entry.' },
  { title: 'Risk you can see', body: 'Liquidation price and distance on every position, a margin-ratio meter, and warnings as a position nears liquidation.' },
  { title: 'Isolated or cross', body: 'Choose margin mode per market. Leverage limits and risk tiers from the venue are applied before you submit.' },
  { title: 'Keyboard-first', body: 'B and S for side, M and L for order type, 1–4 for size presets, ⌘K to jump to any market.' },
  { title: 'Honest live data', body: 'Mark, index, funding and the order book stream in, with a status that shows exactly how fresh the feed is.' },
  { title: 'Clear outcomes', body: 'If an order’s status is uncertain, PerpsX checks it by order ID and says so, instead of guessing or resending.' },
];

export function FeaturesGrid() {
  return (
    <section aria-labelledby="features-title" id="features" className="relative border-y border-white/[0.06]">
      <div className="relative mx-auto max-w-[1280px] px-4 py-16 sm:px-6 sm:py-24">
        <Reveal instant>
          <h2 id="features-title" className="mb-4 max-w-2xl text-3xl font-semibold tracking-[-0.03em] sm:text-[2.75rem] sm:leading-[1.08]">
            Built for traders who check the details.
          </h2>
          <p className="mb-12 max-w-xl text-text-muted">Everything you need to size, enter and manage a position, on one screen.</p>
        </Reveal>
        <ul className="grid grid-cols-1 gap-px overflow-hidden rounded-[var(--radius-panel)] border border-border bg-border sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f) => (
            <li key={f.title} className="bg-bg p-6 sm:p-7">
              <h3 className="mb-2 text-base font-semibold">{f.title}</h3>
              <p className="text-sm leading-relaxed text-text-muted">{f.body}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
