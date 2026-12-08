/**
 * Every failure an agent sees. The message is the whole explanation: an agent
 * cannot read our stderr, so a refusal states the limit and the actual numbers,
 * and an unconfirmed submission says so in those words.
 */
import { redact } from './redact.js';

export type ToolErrorCode =
  | 'session_expired'
  | 'session_unavailable'
  | 'not_authorized'
  | 'config_missing'
  | 'config_invalid'
  | 'trading_halted'
  | 'risk_limit'
  | 'market_not_allowed'
  | 'attribution_unavailable'
  | 'builder_approval_required'
  | 'builder_approval_status'
  | 'duplicate_order'
  | 'preview_required'
  | 'preview_expired'
  | 'preview_mismatch'
  | 'validation'
  | 'venue_unreachable'
  | 'venue_rejected'
  | 'unconfirmed'
  | 'unknown';

export class ToolError extends Error {
  constructor(
    readonly code: ToolErrorCode,
    message: string,
    readonly data?: Record<string, unknown>,
  ) {
    super(redact(message));
    this.name = 'ToolError';
  }
}

export class SessionExpiredError extends ToolError {
  /**
   * Polymarket caps a delegated key at 7 days and will not extend one, so this
   * is a routine end rather than a fault. Recovering it needs a human: either a
   * fresh token from the web app, or the operator's own key. Naming both is
   * deliberate — a user sent only to `authorize` would be asked for a private
   * key they should never have to produce.
   */
  constructor(expiresAt: number) {
    super(
      'session_expired',
      `Perps trading session expired at ${new Date(expiresAt).toISOString()}. `
        + 'A human has to renew it: generate a new agent key at /agent in the PerpsX web app and run '
        + '`npm run login -w @polyperp/mcp -- <token>`, or, with the account wallet\'s own key to hand, '
        + '`npm run authorize -w @polyperp/mcp`. '
        + 'This server never opens a new trading session by itself, so no tool call will recover it.',
      { expiresAt: new Date(expiresAt).toISOString() },
    );
  }
}

/** Thrown when the venue may or may not have accepted a signed order. */
export class UnconfirmedOrderError extends ToolError {
  constructor(clientOrderId: string, detail: string) {
    super(
      'unconfirmed',
      `Order ${clientOrderId} was signed and sent, but its outcome could not be confirmed: ${detail}. `
        + 'It may be live on the venue. Do NOT resubmit — check open_orders and fills for this client order id first; '
        + 'this server keeps the id reserved so an identical place_order is refused as a duplicate.',
      { clientOrderId, outcome: 'unconfirmed' },
    );
  }
}

export function toToolError(error: unknown, fallbackCode: ToolErrorCode = 'unknown'): ToolError {
  if (error instanceof ToolError) return error;
  const message = error instanceof Error ? error.message : String(error);
  const name = error instanceof Error ? error.name : 'Error';
  if (/rate limit/i.test(message)) {
    return new ToolError('venue_unreachable', `Polymarket is rate limiting requests: ${message}`);
  }
  if (/fetch failed|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|network|socket hang up/i.test(message)) {
    return new ToolError('venue_unreachable', `Polymarket could not be reached: ${message}. No data is being guessed.`);
  }
  return new ToolError(fallbackCode, `${name}: ${message}`);
}
