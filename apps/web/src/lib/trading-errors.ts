export type TradingErrorCode =
  | 'VALIDATION'
  | 'INSUFFICIENT_MARGIN'
  | 'SESSION'
  | 'UNEXPECTED_RESPONSE'
  | 'INDETERMINATE'
  | 'LEVERAGE_UNCONFIRMED'
  | 'PRE_SUBMISSION_FAILURE'
  | 'REJECTED'
  | 'BALANCE_OR_ALLOWANCE'
  | 'NETWORK'
  | 'RATE_LIMIT'
  | 'PAUSED'
  | 'RESTRICTED'
  | 'GEO_RESTRICTED'
  | 'FEE_APPROVAL'
  | 'BUILDER_SELF_ACCOUNT'
  | 'BUILDER_APPROVAL_STATUS'
  | 'ATTRIBUTION_UNAVAILABLE'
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
  UNEXPECTED_RESPONSE: { title: 'Order status not confirmed', detail: 'The exchange reply could not be read. The order may still have reached the exchange.', action: 'Check Open Orders, Positions, and Fills before submitting again.', retryable: false },
  INDETERMINATE: { title: 'Order status not confirmed', detail: 'The exchange reply could not be read, so this app cannot confirm whether the order was accepted.', action: 'Check Open Orders, Positions, and Fills before submitting again. Do not submit a different order until you verify its status.', retryable: false },
  LEVERAGE_UNCONFIRMED: { title: 'Leverage not confirmed', detail: 'The exchange did not confirm the requested leverage and margin mode, so the order was not sent.', action: 'Refresh account state, verify the leverage setting, then try again.', retryable: false },
  PRE_SUBMISSION_FAILURE: { title: 'Order not submitted', detail: 'A required exchange check failed before the order was sent.', action: 'Refresh the market and account state, then try again.', retryable: true },
  REJECTED: { title: 'Order rejected', detail: 'The venue did not accept this order.', action: 'Review the order details and try again if they are correct.', retryable: false },
  BALANCE_OR_ALLOWANCE: { title: 'Balance or trading approval needed', detail: 'Polymarket reports that this account lacks available collateral or a required trading approval.', action: 'Refresh the account balance and trading approval, then review the order before trying again.', retryable: false },
  NETWORK: { title: 'Connection problem', detail: 'The request did not complete.', action: 'Check your connection and retry; verify order status before resubmitting.', retryable: true },
  RATE_LIMIT: { title: 'Slow down for a moment', detail: 'Polymarket is rate limiting this account, so the order was not placed.', action: 'Wait about a minute and try again — repeated attempts extend the limit.', retryable: true },
  PAUSED: { title: 'New orders are paused', detail: 'PerpsX has temporarily paused orders that add exposure. Reduce-only orders still require a verified builder-tagged session; cancellations remain available.', action: 'Check the notice at the top of the page and try again later.', retryable: false },
  RESTRICTED: { title: 'This wallet is restricted on PerpsX', detail: 'New positions cannot be opened from this wallet here. Position-closing orders still require a verified builder-tagged session; cancellations and withdrawals remain available.', action: 'Contact the PerpsX team if you think this is a mistake.', retryable: false },
  GEO_RESTRICTED: { title: 'Order unavailable in this location', detail: 'Polymarket’s current location check does not allow this order. Close-only access may still let you reduce an existing position.', action: 'If you think this is a mistake, refresh and contact Polymarket support.', retryable: false },
  FEE_APPROVAL: { title: 'PerpsX approval needed', detail: 'This order was not sent. Approve the displayed PerpsX fee once so every order can carry PerpsX attribution.', action: 'The fee applies only to filled orders. You can still cancel open orders.', retryable: false },
  BUILDER_SELF_ACCOUNT: { title: 'Use a separate trading account', detail: 'This Perps account is registered as the PerpsX builder account. Polymarket requires a different account to trade through a builder.', action: 'Switch to a separate Polymarket Perps account. Open orders can still be cancelled.', retryable: false },
  BUILDER_APPROVAL_STATUS: { title: 'Couldn’t verify your trading approval', detail: 'We could not confirm the fee approval needed for this order, so it was not sent.', action: 'Retry verification. If it still cannot be checked, reconnect your wallet. Open orders can still be cancelled.', retryable: true },
  ATTRIBUTION_UNAVAILABLE: { title: 'Refresh your trading connection', detail: 'We could not verify that this session is ready to trade through PerpsX, so the order was not sent.', action: 'Retry verification to refresh the connection. Open orders can still be cancelled.', retryable: true },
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
  const withdrawable = normalized.match(/^insufficient withdrawable balance \(\$([0-9,]+(?:\.[0-9]+)?) available\)$/i);
  if (withdrawable) return { title: 'Amount exceeds withdrawable balance', detail: `$${withdrawable[1]} is available to withdraw.`, action: 'Enter a smaller amount.', retryable: false };
  if (/^not enough POL for gas$/i.test(normalized)) return { title: 'Not enough POL for gas', detail: 'This account pays Polygon network fees itself, and its wallet has too little POL.', action: 'Add a little POL on Polygon to your wallet, then try again.', retryable: false };
  if (/^amount exceeds withdrawable balance$/i.test(normalized)) return { title: 'Amount exceeds withdrawable balance', detail: 'Perps rejected the amount. Open positions and orders reserve part of your balance.', action: 'Refresh your balance and enter a smaller amount.', retryable: false };
  if (/^insufficient pUSD in your polymarket wallet/i.test(normalized)) return { title: 'Not enough pUSD', detail: 'Your Polymarket wallet does not hold enough pUSD for this deposit.', action: `Add pUSD on Polygon, then deposit at least the minimum.`, retryable: false };
  if (/^transaction cancelled in wallet$/i.test(normalized)) return { title: 'Cancelled in wallet', detail: 'You cancelled the request in your wallet. Nothing was sent.', action: 'Try again when you are ready.', retryable: true };
  if (/^post-only applies to GTC limit orders(?: only)?$/i.test(normalized)) return { title: 'Invalid order options', detail: 'Post-only is available on GTC limit orders.', action: 'Choose a GTC limit order or turn off post-only.', retryable: false };
  if (/^leverage must be a positive finite number$/i.test(normalized)) return { title: 'Check leverage', detail: 'Leverage must be greater than zero.', action: 'Choose a supported leverage value.', retryable: false };
  if (/^maximum slippage must be a non-negative finite number$/i.test(normalized)) return { title: 'Check maximum slippage', detail: 'Maximum slippage must be zero or greater.', action: 'Choose a valid slippage limit.', retryable: false };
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
  const objectError = err && typeof err === 'object'
    ? err as { name?: unknown; message?: unknown; status?: unknown; code?: unknown; restriction?: unknown }
    : undefined;
  const msg = err instanceof Error
    ? err.message
    : typeof objectError?.message === 'string' ? objectError.message : 'Exchange request failed';
  const lower = msg.toLowerCase();
  const status = typeof objectError?.status === 'number' && Number.isInteger(objectError.status)
    ? objectError.status : undefined;
  // The Perps WebSocket SDK puts the venue's rejection code in the message
  // of RequestRejectedError and sets status 200. REST responses may instead
  // populate .code. Only accept a complete code-shaped message here.
  const messageCode = /^(?:builder_[a-z_]+|insufficient_[a-z_]+|invalid_[a-z_]+|account_[a-z_]+|signature_expired|submission_outcome_unknown|upstream_unavailable|internal_error|mark_price_stale)$/.test(lower.trim())
    ? lower.trim() : '';
  const errorCode = typeof objectError?.code === 'string' && objectError.code
    ? objectError.code.toLowerCase() : messageCode;
  const restriction = typeof objectError?.restriction === 'string' ? objectError.restriction.toLowerCase() : '';
  const rejectionLabel = objectError?.name === 'RequestRejectedError'
    && /^[a-z]{2,24}(?:_[a-z]{2,24}){1,5}$/.test(lower.trim())
    ? lower.trim() : '';
  const diagnostic = [
    status != null && status >= 100 && status <= 599 && status !== 200 ? `HTTP ${status}` : '',
    /^[a-z0-9_-]{1,64}$/.test(errorCode) ? errorCode : rejectionLabel,
  ].filter(Boolean).join(' · ');
  const present = (code: TradingErrorCode) => {
    const normalized = new TradingError(msg, code);
    if (diagnostic) normalized.message = `${normalized.message} [Polymarket: ${diagnostic}]`;
    return normalized;
  };

  // The user-facing copy deliberately hides the upstream string, which left no
  // way to diagnose a failure from a real session. The raw error goes to the
  // console so it can be read without putting SDK internals in the UI.
  if (process.env.NODE_ENV !== 'production' && typeof console !== 'undefined') {
    console.warn('[PerpsX] trading error (raw):', msg, err);
  }

  if (errorCode === 'builder_to_self') return present('BUILDER_SELF_ACCOUNT');
  if (errorCode === 'builder_approval_required') return present('FEE_APPROVAL');
  if (/^builder_(?:codes_disabled|not_enabled|approval_version|approval_limit|version_mismatch)$/.test(errorCode)
    || errorCode === 'builder_attribution_unsupported') {
    return present('ATTRIBUTION_UNAVAILABLE');
  }
  if (/builder attribution/i.test(lower)) {
    return present('ATTRIBUTION_UNAVAILABLE');
  }
  if (/builder approval/i.test(lower)) {
    return present('BUILDER_APPROVAL_STATUS');
  }

  // Polymarket's Perps client exposes a stable rejection status/code separately
  // from message text. Use those fields as well so a 4xx isn't flattened into
  // the generic "Something went wrong" state when the SDK wording changes.
  if (/not enough balance\s*\/\s*allowance|missing approvals|allowance is not enough/i.test(lower)
    || /balance.*allowance|missing_approval/.test(errorCode)) {
    return present('BALANCE_OR_ALLOWANCE');
  }
  if (/insufficient.*margin|margin.*insufficient|not enough (?:p?usd|balance|margin)/i.test(lower)
    || /insufficient[_-](?:margin|balance)|not_enough_balance/.test(errorCode)
    || errorCode === 'insufficient_margin_at_fill') {
    return present('INSUFFICIENT_MARGIN');
  }
  if (/account is frozen|account is paused|account.*closed.only|closed.only mode/i.test(lower)
    || /account_(?:frozen|paused|blocked|reduce_only|self_excluded)|closed_only/.test(errorCode + restriction)) {
    return present('REJECTED');
  }
  if (/invalid order payload|size .*lower than the minimum|price .*minimum tick|post.only mode/i.test(lower)
    || /invalid_order|minimum_size|tick_size|instrument_not_open|instrument_post_only|invalid_leverage/.test(errorCode)) {
    return present('VALIDATION');
  }

  // These documented placement errors are actionable even when a gateway
  // response has no useful message string.
  if (/invalid signature|signature expired|account not found for proxy/i.test(lower)
    || /invalid_signature|signature_expired|account_not_found_for_proxy|invalid_credentials/.test(errorCode)) {
    return present('SESSION');
  }
  if (errorCode === 'mark_price_stale') return present('VALIDATION');
  if (errorCode === 'submission_outcome_unknown' || errorCode === 'upstream_unavailable'
    || (errorCode === 'internal_error' && objectError?.name === 'RequestRejectedError')) {
    return present('INDETERMINATE');
  }

  // An explicit SDK rejection is an acknowledgement of failure even when
  // the socket transport used status 200. Keep unrecognized transport errors
  // indeterminate, and never expose arbitrary provider messages.
  if (objectError?.name === 'RequestRejectedError' && status === 200) {
    return present('REJECTED');
  }

  // The SDK prefixes its socket-transport errors with "Perps session …", so
  // matching the bare word "session" below labelled every one of them as an
  // expired login — telling users to reconnect a session that was working. The
  // transport cases are matched first and routed on what actually went wrong.
  // Checked before the parse failure below: while throttled the exchange
  // returns a body the SDK cannot read, so a rate limit would otherwise be
  // reported as a protocol fault and the real cause stay hidden.
  if (/429|rate.?limit|too many requests/i.test(lower)) {
    return present('RATE_LIMIT');
  }

  if (/perps session (unexpected response|command)/i.test(lower)) {
    // The exchange replied with something this SDK version cannot parse. That
    // is a protocol mismatch, not anything the user can fix by reconnecting.
    return present('UNEXPECTED_RESPONSE');
  }
  if (/perps session (closed|connection closed|transport is not open|authentication timed out|subscription timed out)/i.test(lower)) {
    return present('NETWORK');
  }

  // Genuine authentication problems only.
  if (/session (expired|not active|is required)|expired|connect wallet|unauthorized|401/i.test(lower)) {
    return present('SESSION');
  }
  if (/429|rate.?limit|too many/i.test(lower)) return present('RATE_LIMIT');
  if (/reject|order rejected/i.test(lower)) return present('REJECTED');
  if (/insufficient.*margin|margin.*insufficient/i.test(lower)) return present('INSUFFICIENT_MARGIN');
  if (/invalid|minimum|size|notional|post.only/i.test(lower)) return present('VALIDATION');
  if (/network|timeout|fetch failed|econnreset|503|502/i.test(lower)) return present('NETWORK');
  if (status != null && status >= 400 && status < 500) return present('REJECTED');
  return present('UNKNOWN');
}
