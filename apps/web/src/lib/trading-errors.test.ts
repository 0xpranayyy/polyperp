import { describe, expect, it } from 'vitest';
import { normalizeTradingError, TRADING_ERROR_COPY } from './trading-errors';

describe('user-facing attribution failures', () => {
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
});
