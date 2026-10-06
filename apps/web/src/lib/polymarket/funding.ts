import { TradingError } from '@/lib/trading-errors';
import { IndeterminateResultError } from '@/lib/retry';

const MIN_DEPOSIT_PUSD = 10;

export { MIN_DEPOSIT_PUSD };

/** User-facing deposit/withdraw errors aligned with Polymarket Perps funding docs. */
export function normalizeFundingError(err: unknown): Error {
  if (err instanceof TradingError) return err;
  // An indeterminate signed request must keep its own message: telling the user
  // to "retry" here is exactly the wrong advice.
  if (err instanceof IndeterminateResultError) return err;
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();

  if (/connect wallet|session|expired|unauthorized/i.test(lower)) {
    return new TradingError('Connect wallet and renew your Perps session before funding', 'SESSION');
  }
  if (/insufficient|balance|allowance|not enough/i.test(lower)) {
    return new TradingError(
      'Insufficient pUSD in your Polymarket wallet. Add pUSD on Polygon, then deposit at least 10 pUSD to Perps.',
      'VALIDATION',
    );
  }
  if (/user rejected|denied|cancelled signing/i.test(lower)) {
    return new TradingError('Transaction cancelled in wallet', 'VALIDATION');
  }
  if (/relayer|gasless/i.test(lower)) {
    return new TradingError(msg, 'NETWORK');
  }
  if (/network|timeout|fetch failed|503|502/i.test(lower)) {
    return new TradingError('Network error — check connection and retry', 'NETWORK');
  }
  return new Error(msg);
}

export function pusdToBaseUnits(amount: number): bigint {
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new TradingError('Enter a valid amount', 'VALIDATION');
  }
  return BigInt(Math.round(amount * 1e6));
}

export function validateDepositAmount(amount: number) {
  if (!(amount >= MIN_DEPOSIT_PUSD)) {
    throw new TradingError(`Minimum Perps deposit is ${MIN_DEPOSIT_PUSD} pUSD`, 'VALIDATION');
  }
}

export function validateWithdrawAmount(amount: number, available: number) {
  if (!(amount > 0)) {
    throw new TradingError('Enter a valid withdraw amount', 'VALIDATION');
  }
  if (amount > available) {
    throw new TradingError(
      `Insufficient withdrawable balance ($${available.toFixed(2)} available)`,
      'VALIDATION',
    );
  }
}
