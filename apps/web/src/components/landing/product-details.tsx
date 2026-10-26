'use client';

import type { ReactNode } from 'react';
import clsx from 'clsx';
import type { Market } from '@polyperp/shared';
import { calcLiquidationPrice } from '@polyperp/shared';
import { fmtPrice } from '@/lib/format-market';
import { Reveal } from './reveal';
import { PREVIEW_MARGIN } from './terminal-preview';

const LEVERAGE_STEPS = [2, 5, 10, 20, 50];

function stepsFor(m: Market | undefined) {
  const max = m?.maxLeverage || 10;
  const steps = LEVERAGE_STEPS.filter((l) => l <= max);
  return steps.length ? steps : [1];
}

function Frame({ children, caption }: { children: ReactNode; caption: ReactNode }) {
  return (
    <figure className="overflow-hidden rounded-[16px] border border-white/[0.09] bg-[#0b0b0b] shadow-[0_1px_0_rgba(255,255,255,0.04)_inset]">
      {children}
      <figcaption className="border-t border-white/[0.06] px-5 py-3 text-[12px] text-white/55">{caption}</figcaption>
    </figure>
  );
}

function Row({ title, body, facts, figure, flip }: { title: string; body: string; facts?: string[]; figure: ReactNode; flip?: boolean }) {
  return (
    <Reveal>
      <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-2 lg:gap-20">
        <div className={clsx('max-w-[460px]', flip && 'lg:order-2')}>
          <h3 className="text-[1.65rem] font-semibold leading-[1.15] tracking-[-0.03em] sm:text-[2rem]">{title}</h3>
          <p className="mt-4 text-[16px] leading-relaxed text-white/55">{body}</p>
          {facts && (
            <ul className="mt-7 grid grid-cols-2 gap-x-6 border-t border-white/[0.08] text-[14px] text-white/75">
              {facts.map((f) => <li key={f} className="border-b border-white/[0.06] py-2.5">{f}</li>)}
            </ul>
          )}
        </div>
        <div className={clsx(flip && 'lg:order-1')}>{figure}</div>
      </div>
    </Reveal>
  );
}

/** Margin, size and liquidation price for an example margin at each leverage. */
function SizingTable({ market }: { market: Market | undefined }) {
  const dp = market?.priceDecimals ?? 2;
  const mark = market?.markPrice ?? 0;
  const sym = market ? (market.displaySymbol ?? market.symbol).replace(/-USD$/, '') : '';
  return (
    <Frame caption={market && mark > 0
      ? <>Long {market.symbol} at the live mark of ${fmtPrice(mark, dp)}, {PREVIEW_MARGIN.toLocaleString()} pUSD margin. Liquidation uses the market&apos;s {(market.maintenanceMarginPct * 100).toFixed(2)}% maintenance margin.</>
      : 'Loading live market data…'}>
      <table className="data-table w-full text-left text-[13.5px]">
        <thead>
          <tr className="text-[12px] text-white/55">
            <th scope="col" className="px-5 py-3 font-normal">Leverage</th>
            <th scope="col" className="px-5 py-3 text-right font-normal">Notional</th>
            <th scope="col" className="hidden px-5 py-3 text-right font-normal sm:table-cell">Size</th>
            <th scope="col" className="px-5 py-3 text-right font-normal">Liq. price</th>
          </tr>
        </thead>
        <tbody className="font-data tabular-nums">
          {stepsFor(market).map((lev) => {
            const notional = PREVIEW_MARGIN * lev;
            const liq = market && mark > 0 ? calcLiquidationPrice('long', mark, lev, market.maintenanceMarginPct) : 0;
            return (
              <tr key={lev} className="border-t border-white/[0.06]">
                <td className="px-5 py-3 text-white">{lev}×</td>
                <td className="px-5 py-3 text-right text-white/80">${notional.toLocaleString()}</td>
                <td className="hidden px-5 py-3 text-right text-white/60 sm:table-cell">
                  {mark > 0 ? `${(notional / mark).toLocaleString(undefined, { maximumFractionDigits: market?.quantityDecimals ?? 4 })} ${sym}` : '—'}
                </td>
                <td className="px-5 py-3 text-right text-white">{liq > 0 ? `$${fmtPrice(liq, dp)}` : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Frame>
  );
}

/** How far the mark can move against a new long before liquidation, per leverage. */
function DistanceBars({ market }: { market: Market | undefined }) {
  const mmr = market?.maintenanceMarginPct ?? 0;
  const steps = stepsFor(market);
  const rows = steps.map((lev) => ({ lev, pct: Math.max(0, 1 / lev - mmr) }));
  const max = Math.max(...rows.map((r) => r.pct), 0.0001);
  return (
    <Frame caption={market
      ? <>Distance from entry to liquidation for a new long on {market.symbol}: 1 ÷ leverage, less the maintenance margin.</>
      : 'Loading live market data…'}>
      <ul className="space-y-4 px-5 py-6">
        {rows.map(({ lev, pct }) => (
          <li key={lev} className="grid grid-cols-[44px_1fr_64px] items-center gap-4 text-[13.5px]">
            <span className="font-data tabular-nums text-white">{lev}×</span>
            <span className="h-2 overflow-hidden rounded-full bg-white/[0.06]">
              <span className={clsx('block h-full rounded-full', pct / max < 0.12 ? 'bg-red' : pct / max < 0.3 ? 'bg-amber-400' : 'bg-white/80')}
                style={{ width: `${Math.max(1.5, (pct / max) * 100)}%` }} />
            </span>
            <span className="text-right font-data tabular-nums text-white/80">{market ? `${(pct * 100).toFixed(1)}%` : '—'}</span>
          </li>
        ))}
      </ul>
    </Frame>
  );
}

const KEYS: { keys: string[]; label: string }[] = [
  { keys: ['B'], label: 'Long' },
  { keys: ['S'], label: 'Short' },
  { keys: ['M'], label: 'Market order' },
  { keys: ['L'], label: 'Limit order' },
  { keys: ['1', '4'], label: 'Size 25–100%' },
  { keys: ['⌘', '⏎'], label: 'Submit' },
  { keys: ['P', 'O', 'F'], label: 'Switch panels' },
  { keys: ['⌘', 'K'], label: 'Find a market' },
];

function Keycap({ k }: { k: string }) {
  return (
    <kbd className="inline-flex h-8 min-w-8 items-center justify-center rounded-[7px] border border-white/[0.12] border-b-white/[0.2] bg-white/[0.04] px-2 font-sans text-[13px] font-medium text-white shadow-[0_1px_0_rgba(255,255,255,0.06)_inset]">
      {k}
    </kbd>
  );
}

function KeyboardMap() {
  return (
    <Frame caption="Single-key shortcuts pause while you type in a field; ⌘⏎ submits from anywhere. Press ? for the full list.">
      <ul className="grid grid-cols-1 sm:grid-cols-2">
        {KEYS.map(({ keys, label }, i) => (
          <li key={label} className={clsx('flex items-center justify-between gap-4 px-5 py-3.5 text-[14px]',
            'border-white/[0.06]', i > 0 && 'border-t', i === 1 && 'sm:border-t-0', i % 2 === 1 && 'sm:border-l')}>
            <span className="text-white/70">{label}</span>
            <span className="flex items-center gap-1">
              {keys.map((k, j) => (
                <span key={k} className="flex items-center gap-1">
                  {j > 0 && keys.length === 2 && label.startsWith('Size') && <span className="text-white/55">–</span>}
                  <Keycap k={k} />
                </span>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </Frame>
  );
}


/** Isolated: each position has its own margin. Cross: one shared pool. */
function MarginModesGraphic() {
  const pos = (label: string, side: 'long' | 'short') => (
    <span className={clsx('rounded-[6px] px-2 py-1 text-[11px] font-medium', side === 'long' ? 'bg-green/[0.14] text-green' : 'bg-red/[0.14] text-red')}>{label}</span>
  );
  return (
    <div aria-hidden className="grid h-full grid-cols-2 gap-3 p-4">
      <div className="flex flex-col rounded-[10px] border border-white/[0.08] p-3">
        <p className="text-[11px] text-white/55">Isolated</p>
        <div className="mt-auto space-y-2">
          {[['BTC', 'long', 62], ['ETH', 'short', 38]].map(([l, s, w]) => (
            <div key={l as string} className="flex items-center gap-2">
              {pos(l as string, s as 'long' | 'short')}
              <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.07]"><span className="block h-full rounded-full bg-white/60" style={{ width: `${w}%` }} /></span>
            </div>
          ))}
        </div>
      </div>
      <div className="flex flex-col rounded-[10px] border border-white/[0.08] p-3">
        <p className="text-[11px] text-white/55">Cross</p>
        <div className="mt-auto">
          <div className="flex gap-1.5">{pos('BTC', 'long')}{pos('ETH', 'short')}</div>
          <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-white/[0.07]"><span className="block h-full w-[70%] rounded-full bg-white/60" /></span>
          <p className="mt-1.5 text-[10.5px] text-white/55">One shared margin pool</p>
        </div>
      </div>
    </div>
  );
}

/** The real feed pill in its three common states. */
function FeedStatesGraphic() {
  const pill = (label: string, age: string, tone: string, dim?: boolean) => (
    <span className={clsx('inline-flex w-fit items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 text-[12px]', dim && 'opacity-55')}>
      <span className={clsx('h-2 w-2 rounded-full', tone)} />
      <span className="font-medium text-white/85">{label}</span>
      <span className="font-data tabular-nums text-white/55">· {age}</span>
    </span>
  );
  return (
    <div aria-hidden className="flex h-full flex-col justify-center gap-2.5 p-4">
      {pill('Streaming', 'just now', 'bg-green')}
      <span className="ml-6">{pill('Polling', '8s ago', 'bg-green', true)}</span>
      <span className="ml-12">{pill('Delayed', '41s ago', 'bg-amber-400', true)}</span>
    </div>
  );
}

/** What happens when an order's response is lost: look it up, then report. */
function OutcomeGraphic() {
  const steps = [
    { label: 'Order sent', tone: 'bg-white/70' },
    { label: 'Response unclear', tone: 'bg-amber-400' },
    { label: 'Looked up by order ID', tone: 'bg-white/70' },
    { label: 'Result shown, nothing resent', tone: 'bg-green' },
  ];
  return (
    <ol aria-hidden className="relative flex h-full flex-col justify-center gap-2.5 p-4 pl-5">
      <span className="absolute bottom-6 left-[23px] top-6 w-px bg-white/10" />
      {steps.map((s, i) => (
        <li key={s.label} className="relative flex items-center gap-3 text-[12.5px]">
          <span className={clsx('relative h-[7px] w-[7px] shrink-0 rounded-full ring-4 ring-[#0b0b0b]', s.tone)} />
          <span className={i === steps.length - 1 ? 'text-white' : 'text-white/55'}>{s.label}</span>
        </li>
      ))}
    </ol>
  );
}

const MORE = [
  { graphic: MarginModesGraphic, title: 'Isolated or cross', body: 'Pick the margin mode per market. Venue leverage limits and risk tiers are checked before you submit.' },
  { graphic: FeedStatesGraphic, title: 'A feed that says how fresh it is', body: 'The status shows whether prices are streaming, polling or offline, and when they last updated.' },
  { graphic: OutcomeGraphic, title: 'No guessing on outcomes', body: 'If an order’s result is unclear, PerpsX looks it up by order ID and tells you, instead of resending it.' },
];

export function ProductDetails({ market }: { market: Market | undefined }) {
  return (
    <section id="features" aria-labelledby="features-title" className="border-t border-white/[0.06]">
      <div className="mx-auto max-w-[1240px] px-4 py-24 sm:px-8 sm:py-32">
        <Reveal instant>
          <h2 id="features-title" className="max-w-[720px] text-[2.1rem] font-semibold leading-[1.08] tracking-[-0.035em] sm:text-[2.9rem]">
            Every number you need before the order goes out.
          </h2>
        </Reveal>

        <div className="mt-16 space-y-24 sm:mt-20 sm:space-y-32">
          <Row
            title="Size it before you send it."
            body="Enter an amount in pUSD or in contracts. The ticket shows notional, margin and liquidation price as you type, using the market’s own limits."
            facts={['Market and limit', 'GTC, IOC and FOK', 'Post-only, reduce-only', 'TP / SL at entry']}
            figure={<SizingTable market={market} />}
          />
          <Row
            flip
            title="Know how far you are from liquidation."
            body="Every open position shows its liquidation price and the distance from the mark. As a position gets close, PerpsX warns you in the app and, if you allow it, in a browser notification."
            figure={<DistanceBars market={market} />}
          />
          <Row
            title="Trade without the mouse."
            body="Side, order type, size and submit all have a key. ⌘K jumps to any of the listed markets."
            figure={<KeyboardMap />}
          />
        </div>

        <ul className="mt-24 grid grid-cols-1 gap-4 sm:mt-32 md:grid-cols-3 md:gap-5">
          {MORE.map(({ graphic: Graphic, title, body }) => (
            <li key={title}>
              <Reveal className="h-full">
                <div className="flex h-full flex-col overflow-hidden rounded-[16px] border border-white/[0.09] bg-white/[0.015] transition-colors hover:border-white/[0.15]">
                  <div className="h-[150px] border-b border-white/[0.06] bg-[#0b0b0b]"><Graphic /></div>
                  <div className="p-5 sm:p-6">
                    <h3 className="text-[15.5px] font-semibold">{title}</h3>
                    <p className="mt-2 text-[14.5px] leading-relaxed text-white/50">{body}</p>
                  </div>
                </div>
              </Reveal>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
