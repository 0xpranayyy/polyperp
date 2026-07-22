export function fmtUsd(n: number, opts?: { compact?: boolean; decimals?: number }) {
  const { compact = true, decimals = 2 } = opts ?? {};
  if (!Number.isFinite(n)) return '—';
  if (compact) {
    if (Math.abs(n) >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
    if (Math.abs(n) >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
    if (Math.abs(n) >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  }
  return `$${n.toLocaleString(undefined, { maximumFractionDigits: decimals, minimumFractionDigits: decimals > 0 ? Math.min(2, decimals) : 0 })}`;
}

export function fmtPct(n: number, digits = 2) {
  if (!Number.isFinite(n)) return '—';
  return `${n >= 0 ? '+' : ''}${n.toFixed(digits)}%`;
}

export function fmtPrice(n: number, decimals = 2) {
  if (!Number.isFinite(n)) return '—';
  return n.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

/** Shorter prices for narrow panels — drops cents on large values. */
export function fmtPriceCompact(n: number) {
  if (!Number.isFinite(n)) return '—';
  const decimals = Math.abs(n) >= 1000 ? 0 : Math.abs(n) >= 1 ? 2 : 4;
  return n.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: decimals });
}

export function fmtFundingRate(rate: number) {
  if (!Number.isFinite(rate)) return '—';
  return `${(rate * 100).toFixed(4)}%`;
}

export function fundingCountdown(nextFundingTime: string, now = Date.now()) {
  const target = new Date(nextFundingTime).getTime();
  if (!Number.isFinite(target)) return '—';
  const diff = Math.max(0, target - now);
  const h = Math.floor(diff / 3_600_000);
  const m = Math.floor((diff % 3_600_000) / 60_000);
  const s = Math.floor((diff % 60_000) / 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function openInterestNotional(oi: number, markPrice: number) {
  return oi * markPrice;
}
