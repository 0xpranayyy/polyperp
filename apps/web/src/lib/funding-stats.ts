import { annualizedFunding } from '@/lib/screener';

export interface FundingPoint { timestamp: number; rate: number }

export interface FundingSummary {
  /** Mean rate per interval. */
  average: number;
  /** Simple annualized mean. */
  annualized: number;
  /** Sum of rates over the window: what a 1× long paid (positive) or received, as a fraction of notional. */
  cumulative: number;
  /** Share of intervals where longs paid. */
  positiveShare: number;
  latest: number;
}

export function summarizeFundingRates(points: FundingPoint[], intervalHours = 1): FundingSummary | null {
  if (points.length === 0) return null;
  const sum = points.reduce((s, p) => s + p.rate, 0);
  const average = sum / points.length;
  return {
    average,
    annualized: annualizedFunding(average, intervalHours),
    cumulative: sum,
    positiveShare: points.filter((p) => p.rate > 0).length / points.length,
    latest: points[points.length - 1].rate,
  };
}
