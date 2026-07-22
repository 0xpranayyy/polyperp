import { DEFAULT_INTEREST_RATE } from './constants';

export function calcFundingRate(
  perpPrice: number,
  indexPrice: number,
  interestRate = DEFAULT_INTEREST_RATE,
): number {
  if (indexPrice <= 0) return 0;
  const premium = (perpPrice - indexPrice) / indexPrice;
  const rate = premium + interestRate;
  return Math.max(-0.0075, Math.min(0.0075, rate));
}

export function calcFundingPayment(
  positionSize: number,
  markPrice: number,
  fundingRate: number,
  isLong: boolean,
): number {
  const notional = positionSize * markPrice;
  const payment = notional * fundingRate;
  // Longs pay when rate is positive
  return isLong ? -payment : payment;
}
