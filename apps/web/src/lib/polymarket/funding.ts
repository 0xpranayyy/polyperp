import { TradingError } from '@/lib/trading-errors';
import { IndeterminateResultError } from '@/lib/retry';

const MIN_DEPOSIT_PUSD = 10;

/** Polymarket Perps collateral deposit spender on Polygon (SDK production config). */
export const PERPS_DEPOSIT_ADDRESS = '0xdca4af75705dbb50f62437045aff9921947917d2' as const;

export { MIN_DEPOSIT_PUSD };

export type DirectFundingAttempt = {
  id?: string;
  intent?: string;
  wallet: string;
  kind: 'deposit' | 'withdraw';
  amountBase: string;
  startedAt: number;
  reference?: string;
};

const directAttemptKey = (wallet: string, kind: DirectFundingAttempt['kind']) =>
  `perpsx:direct-funding:${wallet.toLowerCase()}:${kind}`;
const directAttemptFallback = new Map<string, DirectFundingAttempt>();

/** Prevent signed funding when browser storage cannot preserve a recovery guard. */
export function assertFundingRecoveryStorage(): void {
  const key = 'perpsx:funding-recovery-storage-check';
  try {
    localStorage.setItem(key, '1');
    localStorage.removeItem(key);
  } catch {
    throw new Error('Funding is paused because this browser cannot save transaction recovery records. Allow site storage for PerpsX and retry.');
  }
}

/** Browser-local guard for a signed direct Perps funding request with unknown status. */
export function getDirectFundingAttempt(wallet: string, kind: DirectFundingAttempt['kind']): DirectFundingAttempt | null {
  const key = directAttemptKey(wallet, kind);
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return directAttemptFallback.get(key) ?? null;
    const value = JSON.parse(raw) as DirectFundingAttempt;
    return value.wallet?.toLowerCase() === wallet.toLowerCase()
      && value.kind === kind && Number.isFinite(value.startedAt) && /^\d+$/.test(value.amountBase)
      ? value : directAttemptFallback.get(key) ?? null;
  } catch { return directAttemptFallback.get(key) ?? null; }
}

export function saveDirectFundingAttempt(attempt: DirectFundingAttempt): void {
  const key = directAttemptKey(attempt.wallet, attempt.kind);
  try { localStorage.setItem(key, JSON.stringify(attempt)); }
  catch { throw new Error('Funding is paused because this browser could not save the transaction recovery record. No transfer was submitted. Allow site storage and retry.'); }
  directAttemptFallback.set(key, attempt);
}

export function clearDirectFundingAttempt(wallet: string, kind: DirectFundingAttempt['kind']): void {
  const key = directAttemptKey(wallet, kind);
  directAttemptFallback.delete(key);
  try { localStorage.removeItem(key); } catch { /* storage may be unavailable */ }
}

/** User-facing deposit/withdraw errors aligned with Polymarket Perps funding docs. */
export function normalizeFundingError(err: unknown, kind: 'deposit' | 'withdraw' = 'deposit'): Error {
  if (err instanceof TradingError) return err;
  // An indeterminate signed request must keep its own message: telling the user
  // to "retry" here is exactly the wrong advice.
  if (err instanceof IndeterminateResultError) return err;
  if (err instanceof FundingOutcomeError) return err;
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();

  if (/connect wallet|session|expired|unauthorized/i.test(lower)) {
    return new TradingError('Connect wallet and renew your Perps session before funding', 'SESSION');
  }
  // The wallet cannot pay network fees. Checked first: these messages also say
  // "insufficient funds", which would otherwise read as a pUSD shortfall.
  if (/insufficient funds for (gas|intrinsic|transfer)|gas required exceeds|intrinsic gas too low|exceeds balance.*gas/i.test(lower)) {
    return new TradingError('Not enough POL for gas', 'VALIDATION');
  }
  if (kind === 'withdraw' && /insufficient|balance|not enough/i.test(lower)) {
    return new TradingError('Amount exceeds withdrawable balance', 'VALIDATION');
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

/**
 * pUSD has 6 decimals: 10 pUSD = 10_000_000n (docs: perps/fund-your-account).
 * Withdrawals round down so the request never exceeds what the user typed.
 */
export function pusdToBaseUnits(amount: number, rounding: 'nearest' | 'down' = 'nearest'): bigint {
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new TradingError('Enter a valid amount', 'VALIDATION');
  }
  const scaled = amount * 1e6;
  // Small epsilon so 1.1 * 1e6 = 1099999.9999 still floors to 1_100_000.
  return BigInt(rounding === 'down' ? Math.floor(scaled + 1e-6) : Math.round(scaled));
}

/**
 * A deposit or withdrawal reached a definite, non-success outcome after it was
 * signed (reverted, removed by a reorg). `retryable` says whether offering an
 * immediate retry is safe; after a reorg the user should check first.
 */
export class FundingOutcomeError extends Error {
  constructor(message: string, readonly retryable: boolean) {
    super(message);
    this.name = 'FundingOutcomeError';
  }
}

/** Prevent an externally funded operation from signing on a different active Polymarket account. */
export class FundingWalletMismatchError extends Error {
  constructor() {
    super('The active Polymarket wallet changed. No Perps deposit was started; switch back to the wallet that received these funds.');
    this.name = 'FundingWalletMismatchError';
  }
}

export function assertFundingWallet(expected: string, actual: string) {
  if (!/^0x[0-9a-f]{40}$/i.test(expected) || !/^0x[0-9a-f]{40}$/i.test(actual)
    || expected.toLowerCase() !== actual.toLowerCase()) throw new FundingWalletMismatchError();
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

/** Check before prompting and grant only the pUSD allowance needed for this deposit. */
export async function ensureExactAllowance(
  required: bigint,
  readAllowance: () => Promise<bigint>,
  approve: (amount: bigint) => Promise<void>,
): Promise<boolean> {
  if (required <= BigInt(0)) throw new Error('Approval amount must be positive');
  if (await readAllowance() >= required) return false;
  await approve(required);
  return true;
}
