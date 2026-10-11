import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { Reveal } from './reveal';

const NODES = [
  {
    title: 'Your wallet',
    role: 'Holds your keys',
    facts: ['Signs a trading session that lasts 24 hours', 'Revoke the session at any time'],
  },
  {
    title: 'PerpsX',
    role: 'The interface',
    facts: ['Builds and checks each order', 'Never holds funds or sees your key'],
    accent: true,
  },
  {
    title: 'Polymarket Perps',
    role: 'The venue',
    facts: ['Matching, margin, funding and liquidation', 'Holds your pUSD collateral'],
  },
];

const LINKS = ['signs the session', 'sends signed orders'];

const STEPS = [
  { n: 1, title: 'Connect a wallet', body: 'Browse every market first. Connect when you want to place an order; your wallet signs a 24-hour session.', href: '/docs/quickstart', cta: 'Quickstart' },
  { n: 2, title: 'Deposit pUSD', body: 'Move pUSD from your Polymarket wallet into Perps. The minimum deposit is 10 pUSD.', href: '/docs/deposits-and-withdrawals', cta: 'Deposits and withdrawals' },
  { n: 3, title: 'Place an order', body: 'Pick a side and an amount. Check margin and liquidation price in the ticket, then submit.', href: '/docs/terminal-tour', cta: 'Terminal tour' },
];

/** Small, accurate fragments of the real UI for each step. Decorative, so hidden from screen readers. */
function StepFigure({ n }: { n: number }) {
  if (n === 1) {
    return (
      <div aria-hidden className="flex items-center justify-between gap-3 rounded-[12px] border border-white/[0.08] bg-black/40 p-3">
        <span className="flex items-center gap-2 text-[13px] text-white/50">
          <span className="h-2 w-2 rounded-full bg-white/25" />Not connected
        </span>
        <span className="rounded-full bg-white px-3.5 py-1.5 text-[12.5px] font-semibold text-black">Connect</span>
      </div>
    );
  }
  if (n === 2) {
    return (
      <div aria-hidden className="rounded-[12px] border border-white/[0.08] bg-black/40 p-3">
        <div className="flex items-center justify-between rounded-[9px] border border-white/[0.1] px-3 py-2">
          <span className="font-data text-[15px] tabular-nums text-white">250.00</span>
          <span className="text-[12px] text-white/55">pUSD</span>
        </div>
        <p className="mt-2 flex justify-between text-[11.5px] text-white/55"><span>Minimum 10 pUSD</span><span>Deposit</span></p>
      </div>
    );
  }
  return (
    <div aria-hidden className="rounded-[12px] border border-white/[0.08] bg-black/40 p-3">
      <div className="grid grid-cols-2 gap-1 rounded-[9px] bg-white/[0.05] p-1">
        <span className="rounded-[6px] bg-green py-1.5 text-center text-[12.5px] font-semibold text-black">Long</span>
        <span className="py-1.5 text-center text-[12.5px] text-white/55">Short</span>
      </div>
      <p className="mt-2 flex justify-between text-[11.5px] text-white/55"><span>Liquidation price</span><span className="font-data tabular-nums text-white/70">shown before submit</span></p>
    </div>
  );
}

export function HowItFits() {
  return (
    <section aria-labelledby="fits-title" className="border-t border-white/[0.06]">
      <div className="mx-auto max-w-[1240px] px-4 py-24 sm:px-8 sm:py-32">
        <Reveal instant>
          <h2 id="fits-title" className="max-w-[640px] text-[2.1rem] font-semibold leading-[1.08] tracking-[-0.035em] sm:text-[2.9rem]">
            Your keys. Polymarket&apos;s venue. Our terminal.
          </h2>
          <p className="mt-5 max-w-[540px] text-[16px] leading-relaxed text-white/55">
            PerpsX is the interface. Execution and custody stay on Polymarket Perps, and every order is signed by a session your wallet approved.
          </p>
        </Reveal>

        <Reveal>
          <ol className="mt-16 grid grid-cols-1 items-stretch gap-3 lg:grid-cols-[1fr_auto_1fr_auto_1fr] lg:gap-0">
            {NODES.map((node, i) => (
              <li key={node.title} className="contents">
                <div className={node.accent
                  ? 'rounded-[16px] border border-white/[0.16] bg-white/[0.04] p-6'
                  : 'rounded-[16px] border border-white/[0.09] p-6'}>
                  <p className="text-[12.5px] text-white/55">{node.role}</p>
                  <h3 className="mt-1 text-[1.3rem] font-semibold tracking-[-0.02em]">{node.title}</h3>
                  <ul className="mt-5 space-y-2 border-t border-white/[0.07] pt-4 text-[14px] text-white/65">
                    {node.facts.map((f) => <li key={f}>{f}</li>)}
                  </ul>
                </div>
                {i < LINKS.length && (
                  <div aria-hidden className="flex items-center justify-center py-1 lg:w-36 lg:flex-col lg:py-0">
                    <span className="h-5 w-px bg-white/15 lg:h-px lg:w-full" />
                    <span className="mx-3 whitespace-nowrap text-[12px] text-white/55 lg:mx-0 lg:my-2">{LINKS[i]}</span>
                    <span className="h-5 w-px bg-white/15 lg:h-px lg:w-full" />
                  </div>
                )}
              </li>
            ))}
          </ol>
        </Reveal>

        <div className="mt-24 sm:mt-32">
          <Reveal instant>
            <h3 className="text-[1.65rem] font-semibold tracking-[-0.03em] sm:text-[2rem]">From wallet to first position</h3>
            <p className="mt-3 max-w-[480px] text-[15.5px] leading-relaxed text-white/50">Three steps. You can browse every market before the first one.</p>
          </Reveal>

          <ol className="relative mt-12 grid grid-cols-1 gap-4 md:grid-cols-3 md:gap-5">
            {/* The rail: vertical on phones, horizontal through the step numbers from md. */}
            <span aria-hidden className="absolute bottom-6 left-[27px] top-6 w-px bg-gradient-to-b from-white/20 via-white/10 to-transparent md:bottom-auto md:left-6 md:right-6 md:top-[27px] md:h-px md:w-auto md:bg-gradient-to-r" />
            {STEPS.map((s) => (
              <li key={s.n} className="relative">
                <Reveal className="h-full">
                  <div className="flex h-full gap-4 md:flex-col md:gap-0">
                    <span className="relative z-10 flex h-[54px] w-[54px] shrink-0 items-center justify-center rounded-full border border-white/[0.14] bg-bg font-data text-[17px] font-semibold tabular-nums text-white md:mb-6">
                      {s.n}
                    </span>
                    <div className="flex flex-1 flex-col rounded-[16px] border border-white/[0.08] bg-white/[0.02] p-5 transition-colors hover:border-white/[0.14] sm:p-6">
                      <h4 className="text-[17px] font-semibold tracking-[-0.01em]">{s.title}</h4>
                      <p className="mt-2 flex-1 text-[14.5px] leading-relaxed text-white/50">{s.body}</p>
                      <div className="mt-5"><StepFigure n={s.n} /></div>
                      <Link href={s.href} className="group mt-5 inline-flex items-center gap-1.5 self-start text-[14px] text-white/70 transition-colors hover:text-white focus-ring rounded-sm">
                        {s.cta}<ArrowRight aria-hidden="true" size={14} className="transition-transform group-hover:translate-x-0.5" />
                      </Link>
                    </div>
                  </div>
                </Reveal>
              </li>
            ))}
          </ol>
        </div>

        <p className="mt-16 max-w-[720px] text-[13px] leading-relaxed text-white/55">
          Perpetual futures are leveraged and can lose more than you expect, including through liquidation.{' '}
          <Link href="/legal/risk" className="text-white/60 underline decoration-white/25 underline-offset-4 hover:text-white">Read the risk disclosure</Link>.
        </p>
      </div>
    </section>
  );
}
