import clsx from 'clsx';

/**
 * Large currency figure with the cents de-emphasised, e.g. $12,480.<span>52</span>.
 * Unknown values render as an em dash, never as $0.00.
 */
export function Money({ value, className, sign = false, mutedCents = true }: {
  value: number | null | undefined;
  className?: string;
  sign?: boolean;
  /** Shrink and dim the cents; turn off for small inline figures. */
  mutedCents?: boolean;
}) {
  if (value == null || !Number.isFinite(value)) return <span className={className}>—</span>;
  const neg = value < 0;
  const [whole, cents] = Math.abs(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).split('.');
  return (
    <span className={clsx('tabular-nums tracking-[-0.02em]', className)}>
      {sign ? (neg ? '−' : '+') : neg ? '−' : ''}${whole}
      <span className={mutedCents ? 'text-[0.6em] text-white/40' : undefined}>.{cents}</span>
    </span>
  );
}
