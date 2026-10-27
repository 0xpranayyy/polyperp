import clsx from 'clsx';
import { Money } from '@/components/ui';

export interface BalancePart {
  label: string;
  value: number;
  hint: string;
  /** Tailwind background class for the bar segment and legend swatch. */
  tone: string;
}

/** Account value with a segmented breakdown of where the collateral sits. Display only. */
export function WalletBalance({
  balance,
  parts,
  walletPusd,
  walletPusdLoading = false,
  walletPusdFailed = false,
}: {
  balance: number | null;
  parts: BalancePart[];
  /** pUSD held by the Polymarket wallet, separate from Perps account equity. */
  walletPusd?: number | null;
  walletPusdLoading?: boolean;
  walletPusdFailed?: boolean;
}) {
  const total = Math.max(balance ?? 0, 1e-9);
  const visible = parts.filter((p) => p.value > 0);
  return (
    <section aria-label="Balance" className="surface-card rounded-[var(--radius-panel)] border border-border px-5 py-6 sm:px-7 sm:py-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm text-text-muted">Perps account value</p>
          <p className="text-xs text-text-dim">Perps portfolio equity · pUSD</p>
        </div>
        {walletPusd !== undefined && (
          <div className="min-w-36 rounded-xl border border-border bg-white/[0.025] px-3 py-2 text-right">
            <p className="text-xs text-text-muted">Wallet pUSD</p>
            <p className="mt-0.5 text-sm font-medium tabular-nums text-white">
              {walletPusdFailed ? 'Unavailable' : walletPusdLoading ? 'Checking…' : <Money value={walletPusd} />}
            </p>
            <p className="text-[11px] text-text-dim">On Polygon · outside Perps collateral</p>
          </div>
        )}
      </div>
      <Money value={balance} className="mt-1 block text-[2.6rem] font-semibold leading-none sm:text-[3.25rem]" />

      {/* Segments are separated by a 2px gap so small parts stay legible. */}
      <div className="mt-6 flex h-2.5 gap-[2px] overflow-hidden rounded-full bg-white/[0.06]" aria-hidden>
        {visible.map((p) => (
          <div key={p.label} className={clsx('h-full first:rounded-l-full last:rounded-r-full transition-[width] duration-700', p.tone)}
            style={{ width: `${(p.value / total) * 100}%` }} />
        ))}
      </div>

      <dl className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
        {parts.map((p) => (
          <div key={p.label}>
            <dt className="flex items-center gap-2 text-xs text-text-muted">
              <span aria-hidden className={clsx('h-2 w-2 rounded-[3px]', p.tone)} />{p.label}
            </dt>
            <dd className="mt-1"><Money value={p.value} className="text-lg font-medium" /></dd>
            <p className="text-xs text-text-dim">{p.hint}</p>
          </div>
        ))}
      </dl>
    </section>
  );
}
