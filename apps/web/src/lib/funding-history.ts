/**
 * Funding payments (Perps `GET /v1/account/funding`).
 *
 * The API documents `funding` as "Funding paid in USD" and `size` as the signed
 * position size (positive = long). Rather than rely on the sign of `funding`,
 * the direction comes from the documented rule: a positive rate means longs pay
 * shorts. So the account paid when rate × size > 0 and received when it is < 0.
 */
import type { FundingPayment } from '@polyperp/shared';

export function fundingDirection(rate: number, size: number): 'paid' | 'received' | 'none' {
  const x = rate * size;
  return x > 0 ? 'paid' : x < 0 ? 'received' : 'none';
}

/** Account-perspective amount: negative when paid, positive when received. */
export function signedFunding(rate: number, size: number, funding: number): { amount: number; direction: 'paid' | 'received' | 'none' } {
  const direction = fundingDirection(rate, size);
  const mag = Math.abs(funding);
  // No rate or no position: keep the venue's value rather than guess a side.
  if (direction === 'none') return { amount: funding, direction: funding === 0 ? 'none' : funding > 0 ? 'received' : 'paid' };
  return { amount: direction === 'paid' ? -mag : mag, direction };
}

export interface FundingMarketSummary { marketId: string; paid: number; received: number; net: number; count: number }
export interface FundingSummary { paid: number; received: number; net: number; count: number; byMarket: FundingMarketSummary[] }

export function summarizeFunding(payments: FundingPayment[]): FundingSummary {
  let paid = 0;
  let received = 0;
  const map = new Map<string, FundingMarketSummary>();
  for (const p of payments) {
    const m = map.get(p.marketId) ?? { marketId: p.marketId, paid: 0, received: 0, net: 0, count: 0 };
    if (p.amount < 0) { paid += -p.amount; m.paid += -p.amount; } else { received += p.amount; m.received += p.amount; }
    m.net += p.amount;
    m.count += 1;
    map.set(p.marketId, m);
  }
  const byMarket = [...map.values()].sort((a, b) => Math.abs(b.net) - Math.abs(a.net));
  return { paid, received, net: received - paid, count: payments.length, byMarket };
}

export const FUNDING_RANGES = [
  { id: '7d', label: '7D', days: 7 },
  { id: '30d', label: '30D', days: 30 },
  { id: '90d', label: '90D', days: 90 },
] as const;
export type FundingRange = (typeof FUNDING_RANGES)[number]['id'];
