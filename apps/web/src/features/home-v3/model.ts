import { calcLiquidationPrice, type Market } from '@polyperp/shared';
import { fmtUsd } from '@/lib/format-market';

export type Observation = { time: number; price: number };
export function observe(
  points: Observation[],
  point: Observation,
): Observation[] {
  if (
    !Number.isFinite(point.price) ||
    point.price <= 0 ||
    !Number.isFinite(point.time)
  )
    return points;
  const last = points.at(-1);
  if (last && point.time <= last.time) return points;
  return [...points, point].slice(-180);
}
export function geometry(
  points: Observation[],
  width = 1000,
  height = 300,
  extra?: number,
) {
  const valid = points.filter(
    (p) => Number.isFinite(p.price) && p.price > 0 && Number.isFinite(p.time),
  );
  if (valid.length < 2) return null;
  const values = valid.map((p) => p.price);
  if (extra != null && Number.isFinite(extra) && extra > 0) values.push(extra);
  const lo = Math.min(...values),
    hi = Math.max(...values);
  const pad = Math.max((hi - lo) * 0.2, hi * 0.0002);
  const min = lo - pad,
    max = hi + pad;
  const t0 = valid[0].time,
    duration = Math.max(1, valid.at(-1)!.time - t0);
  const y = (price: number) => height - ((price - min) / (max - min)) * height;
  const coords = valid.map((p) => ({
    x: ((p.time - t0) / duration) * width,
    y: y(p.price),
    ...p,
  }));
  return {
    coords,
    path: coords
      .map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(2)},${p.y.toFixed(2)}`)
      .join(' '),
    y,
    min,
    max,
  };
}
export function demo(market: Market | undefined, leverage: number) {
  if (
    !market ||
    !Number.isFinite(market.markPrice) ||
    market.markPrice <= 0 ||
    !Number.isFinite(leverage) ||
    leverage < 1 ||
    leverage > market.maxLeverage ||
    !Number.isFinite(market.maintenanceMarginPct) ||
    market.maintenanceMarginPct < 0
  )
    return null;
  const liquidation = calcLiquidationPrice(
    'long',
    market.markPrice,
    leverage,
    market.maintenanceMarginPct,
  );
  return {
    liquidation,
    distance: Math.max(
      0,
      ((market.markPrice - liquidation) / market.markPrice) * 100,
    ),
    notional: 1000 * leverage,
  };
}
export function riskOf(distance: number) {
  return distance < 3 ? 'High' : distance < 8 ? 'Elevated' : 'Lower';
}
export function venueStats(markets: Market[]) {
  if (!markets.length) return null;
  return {
    count: markets.length,
    volume: markets.every(
      (m) =>
        m.volume24hAvailable !== false &&
        Number.isFinite(m.volume24h) &&
        m.volume24h >= 0,
    )
      ? markets.reduce((n, m) => n + m.volume24h, 0)
      : null,
    interest: markets.every(
      (m) =>
        Number.isFinite(m.openInterest) &&
        m.openInterest >= 0 &&
        Number.isFinite(m.markPrice) &&
        m.markPrice > 0,
    )
      ? markets.reduce((n, m) => n + m.openInterest * m.markPrice, 0)
      : null,
  };
}
export const HOME_FAQ = [
  {
    q: 'How do I connect?',
    a: 'Enter the beta and connect your wallet. A trading session lets the terminal submit orders to your Polymarket account after authorization. Review the session permissions before signing; you can revoke your session.',
  },
  {
    q: 'Does PerpsX hold my funds?',
    a: 'Your pUSD collateral sits in your Polymarket Perps account. PerpsX builds orders; Polymarket Perps matches, margins and settles them. Your wallet private key is never shared with PerpsX. Trading sessions have separate, revocable permissions.',
  },
  {
    q: 'What can I use as collateral?',
    a: 'Perpetual positions use pUSD collateral. The Wallet page shows supported funding routes, minimums, balances and withdrawal options before you proceed.',
  },
  {
    q: 'Which markets can I trade?',
    a: 'Browse the live market directory for perpetual futures listed on Polymarket Perps, including crypto, stocks, indices and commodities. Availability and leverage vary by market.',
  },
  {
    q: 'How is funding paid?',
    a: 'Funding moves between longs and shorts at each market’s funding interval. The terminal shows the current rate and the next payment time when the venue provides them.',
  },
  {
    q: 'When am I liquidated?',
    a: 'When your equity falls below the maintenance margin your positions require. Requirements vary by market and position. The terminal shows estimated liquidation information before submission. Leverage increases risk, and losses can consume your collateral.',
  },
  {
    q: 'What does it cost?',
    a: 'Trading may include venue maker or taker fees and a configured PerpsX builder fee. Review the fee estimate in the order ticket and the current fee schedule. Funding and liquidation charges may also apply.',
  },
];

/** The adapter uses zero as a change fallback when the session open is missing. */
export function knownChange(market: Market): number | null {
  return Number.isFinite(market.openPrice24h) &&
    market.openPrice24h! > 0 &&
    Number.isFinite(market.change24h)
    ? market.change24h
    : null;
}
export function knownFunding(market: Market): number | null {
  return market.nextFundingTime &&
    Number.isFinite(Date.parse(market.nextFundingTime)) &&
    Number.isFinite(market.fundingRate)
    ? market.fundingRate
    : null;
}

/** Preserve venue precision so small positive assets never appear as a zero quote. */
export function homePrice(value?: number, decimals?: number): string {
  if (value == null || !Number.isFinite(value) || value <= 0) return '—';
  const precision =
    decimals != null &&
    Number.isInteger(decimals) &&
    decimals >= 0 &&
    decimals <= 20
      ? decimals
      : Math.min(20, Math.max(2, 2 - Math.floor(Math.log10(value))));
  if (Number(value.toFixed(precision)) === 0) return `$${value.toPrecision(3)}`;
  return fmtUsd(value, { compact: false, decimals: precision });
}
