import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { DEFAULT_TRADE_HREF } from '@/lib/config';
import { Reveal } from './reveal';

/** Last word on the page: one line, two actions. */
export function ClosingCta({ marketCount }: { marketCount: number }) {
  return (
    <section aria-labelledby="closing-title" className="border-t border-white/[0.06]">
      <div className="mx-auto max-w-[1240px] px-4 py-28 text-center sm:px-8 sm:py-36">
        <Reveal>
          <h2 id="closing-title" className="mx-auto max-w-[760px] text-balance text-[2.4rem] font-semibold leading-[1.04] tracking-[-0.045em] sm:text-[3.75rem]">
            The markets are open. So is the terminal.
          </h2>
          <p className="mx-auto mt-6 max-w-[480px] text-[16px] leading-relaxed text-white/55 sm:text-[17px]">
            {marketCount > 0 ? `Browse all ${marketCount} markets without a wallet.` : 'Browse every market without a wallet.'} Connect when you&apos;re ready to trade.
          </p>
          <div className="mt-10 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link href={DEFAULT_TRADE_HREF}
              className="inline-flex h-12 w-full max-w-[280px] items-center justify-center gap-2 rounded-full bg-brand px-7 text-[15px] font-semibold text-black transition-[filter] hover:brightness-105 focus-ring sm:w-auto">
              Launch app<ArrowUpRight aria-hidden="true" size={17} />
            </Link>
            <Link href="/markets"
              className="inline-flex h-12 w-full max-w-[280px] items-center justify-center rounded-full px-7 text-[15px] font-medium text-white/80 ring-1 ring-inset ring-white/[0.14] transition-colors hover:bg-white/[0.05] hover:text-white focus-ring sm:w-auto">
              Explore markets
            </Link>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
