import { describe, expect, it } from 'vitest';
import { normalizeTradingError, TRADING_ERROR_COPY } from './trading-errors';

describe('user-facing attribution failures', () => {
  it.each([
    ['builder_approval_required', 'FEE_APPROVAL'],
    ['builder_to_self', 'BUILDER_SELF_ACCOUNT'],
    ['insufficient_margin_at_fill', 'INSUFFICIENT_MARGIN'],
    ['submission_outcome_unknown', 'INDETERMINATE'],
    ['internal_error', 'INDETERMINATE'],
    ['unrecognized_venue_rejection', 'REJECTED'],
  ] as const)('handles a WebSocket rejection %s with HTTP 200', (message, code) => {
    const error = normalizeTradingError({ name: 'RequestRejectedError', status: 200, message });
    expect(error.code).toBe(code);
    expect(error.message).not.toContain('HTTP 200');
  });

  it('explains that the builder account cannot trade through its own attribution', () => {
    const presentation = TRADING_ERROR_COPY.BUILDER_SELF_ACCOUNT;
    expect(presentation.title).toMatch(/separate trading account/i);
    expect(presentation.detail).toMatch(/different account/i);
    expect(presentation.action).toMatch(/switch to a separate/i);
    expect(presentation.retryable).toBe(false);
  });

  it.each(['BUILDER_APPROVAL_STATUS', 'ATTRIBUTION_UNAVAILABLE'] as const)(
    '%s uses clear order guidance without exposing internal terms',
    (code) => {
      const presentation = TRADING_ERROR_COPY[code];

      expect(presentation.detail).toMatch(/was not sent/i);
      expect(presentation.action).toMatch(/retry verification/i);
      expect(presentation.action).toMatch(/open orders can still be cancelled/i);
      expect(`${presentation.title} ${presentation.detail} ${presentation.action}`)
        .not.toMatch(/builder|attribution|tagged session|approval status/i);
    },
  );

  it('does not copy raw attribution diagnostics into the displayed error', () => {
    const error = normalizeTradingError(new Error('PerpsX builder attribution is unavailable; session token 0xsecret'));

    expect(error.message).toContain('Refresh your trading connection');
    expect(error.message).toContain('order was not sent');
    expect(error.message).not.toContain('0xsecret');
    expect(error.message).not.toMatch(/builder attribution|session token/i);
  });

  it('uses documented Perps response codes and preserves safe diagnostics', () => {
    const error = normalizeTradingError({
      name: 'RequestRejectedError',
      message: 'Request rejected',
      status: 422,
      code: 'builder_approval_required',
    });

    expect(error.code).toBe('FEE_APPROVAL');
    expect(error.message).toContain('HTTP 422 · builder_approval_required');
  });

  it('keeps a submitted order outcome uncertain when the gateway says so', () => {
    const error = normalizeTradingError({
      name: 'RequestRejectedError',
      status: 503,
      code: 'submission_outcome_unknown',
    });

    expect(error.code).toBe('INDETERMINATE');
    expect(error.message).toContain('submission_outcome_unknown');
  });

  it('never copies unsafe provider codes into user-facing errors', () => {
    const error = normalizeTradingError({
      status: 422,
      code: 'signature=0x1234;token=secret',
      message: 'Request rejected',
    });

    expect(error.message).toContain('HTTP 422');
    expect(error.message).not.toContain('0x1234');
    expect(error.message).not.toContain('token=secret');
  });
});
