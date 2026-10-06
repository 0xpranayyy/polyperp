export type TradingErrorCode =
  | 'VALIDATION'
  | 'INSUFFICIENT_MARGIN'
  | 'SESSION'
  | 'REJECTED'
  | 'NETWORK'
  | 'RATE_LIMIT'
  | 'UNKNOWN';

export type TradingErrorPresentation = {
  title: string;
  detail: string;
  action: string;
  retryable: boolean;
};

export const TRADING_ERROR_COPY: Record<Exclude<TradingErrorCode, 'VALIDATION'>, TradingErrorPresentation> = {
  INSUFFICIENT_MARGIN: { title: 'Not enough margin', detail: 'Your available margin cannot cover this order.', action: 'Reduce the order size or add collateral.', retryable: false },
  SESSION: { title: 'Trading session needed', detail: 'Your wallet trading session is not active.', action: 'Reconnect your wallet and open a trading session.', retryable: false },
  REJECTED: { title: 'Order rejected', detail: 'The venue did not accept this order.', action: 'Review the order details and try again if they are correct.', retryable: false },
  NETWORK: { title: 'Connection problem', detail: 'The request did not complete.', action: 'Check your connection and retry; verify order status before resubmitting.', retryable: true },
  RATE_LIMIT: { title: 'Too many requests', detail: 'The trading service is rate limiting requests.', action: 'Wait a moment and try again.', retryable: true },
  UNKNOWN: { title: 'Something went wrong', detail: 'The order could not be completed.', action: 'Check your open orders and try again if no order was created.', retryable: true },
};

function validationCopy(raw: string): TradingErrorPresentation {
  const normalized = raw.trim();
  if (/^enter a valid (amount|withdraw amount|size|limit price)$/i.test(normalized)) {
    const subject = /withdraw/i.test(normalized) ? 'withdrawal amount' : /size/i.test(normalized) ? 'order size' : /price/i.test(normalized) ? 'limit price' : 'amount';
    return { title: 'Check your input', detail: `Enter a valid ${subject}.`, action: 'Correct the value and try again.', retryable: false };
  }
  const notional = normalized.match(/^minimum notional is \$([0-9]+(?:\.[0-9]+)?)$/i);
  if (notional) return { title: 'Order is below minimum', detail: `Minimum order notional is $${notional[1]}.`, action: 'Increase the order size.', retryable: false };
  const deposit = normalized.match(/^minimum (?:perps )?deposit is ([0-9]+(?:\.[0-9]+)?) pUSD$/i);
  if (deposit) return { title: 'Deposit is below minimum', detail: `Minimum deposit is ${deposit[1]} pUSD.`, action: 'Enter at least the minimum amount.', retryable: false };
  if (/^post-only applies to GTC limit orders(?: only)?$/i.test(normalized)) return { title: 'Invalid order options', detail: 'Post-only is available on GTC limit orders.', action: 'Choose a GTC limit order or turn off post-only.', retryable: false };
  if (/^[A-Z0-9-]{2,20} supports isolated margin only$/i.test(normalized)) return { title: 'Margin mode unavailable', detail: 'This market supports isolated margin only.', action: 'Select isolated margin.', retryable: false };
  if (/^[A-Z0-9-]{2,20} has settled and no longer accepts orders$/i.test(normalized)) return { title: 'Market is settled', detail: 'This market no longer accepts orders.', action: 'Choose another market.', retryable: false };
  return { title: 'Check your order', detail: 'One or more order settings are invalid.', action: 'Review the size, price, and order options.', retryable: false };
}

export class TradingError extends Error {
  readonly code: TradingErrorCode;
  readonly cause: unknown;
  readonly title: string;
  readonly detail: string;
  readonly action: string;
  readonly retryable: boolean;

  constructor(rawMessage: string, code: TradingErrorCode = 'UNKNOWN') {
    const copy = code === 'VALIDATION' ? validationCopy(rawMessage) : TRADING_ERROR_COPY[code];
    super(`${copy.title}: ${copy.detail} ${copy.action}`);
    this.name = 'TradingError';
    this.code = code;
    this.cause = rawMessage;
    this.title = copy.title;
    this.detail = copy.detail;
    this.action = copy.action;
    this.retryable = copy.retryable;
  }
}

export function normalizeTradingError(err: unknown): TradingError {
  if (err instanceof TradingError) return err;
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  if (/session|expired|connect wallet|unauthorized|401/i.test(lower)) return new TradingError(msg, 'SESSION');
  if (/429|rate.?limit|too many/i.test(lower)) return new TradingError(msg, 'RATE_LIMIT');
  if (/reject|order rejected/i.test(lower)) return new TradingError(msg, 'REJECTED');
  if (/insufficient.*margin|margin.*insufficient/i.test(lower)) return new TradingError(msg, 'INSUFFICIENT_MARGIN');
  if (/invalid|minimum|size|notional|post.only/i.test(lower)) return new TradingError(msg, 'VALIDATION');
  if (/network|timeout|fetch failed|econnreset|503|502/i.test(lower)) return new TradingError(msg, 'NETWORK');
  return new TradingError(msg, 'UNKNOWN');
}
