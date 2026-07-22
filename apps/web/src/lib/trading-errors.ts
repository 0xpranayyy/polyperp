export type TradingErrorCode =
  | 'VALIDATION'
  | 'INSUFFICIENT_MARGIN'
  | 'SESSION'
  | 'REJECTED'
  | 'NETWORK'
  | 'RATE_LIMIT'
  | 'UNKNOWN';

export class TradingError extends Error {
  code: TradingErrorCode;

  constructor(message: string, code: TradingErrorCode = 'UNKNOWN') {
    super(message);
    this.name = 'TradingError';
    this.code = code;
  }
}

export function normalizeTradingError(err: unknown): TradingError {
  if (err instanceof TradingError) return err;
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  if (/session|expired|connect wallet|unauthorized|401/i.test(lower)) {
    return new TradingError(msg, 'SESSION');
  }
  if (/429|rate.?limit|too many/i.test(lower)) {
    return new TradingError(msg, 'RATE_LIMIT');
  }
  if (/reject|invalid|minimum|insufficient|margin|size|notional/i.test(lower)) {
    return new TradingError(msg, /insufficient|margin/i.test(lower) ? 'INSUFFICIENT_MARGIN' : 'VALIDATION');
  }
  if (/network|timeout|fetch failed|econnreset|503|502/i.test(lower)) {
    return new TradingError(msg, 'NETWORK');
  }
  return new TradingError(msg, 'UNKNOWN');
}
