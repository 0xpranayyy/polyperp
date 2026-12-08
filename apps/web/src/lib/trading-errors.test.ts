import { describe, expect, it } from 'vitest';
import { normalizeTradingError, TRADING_ERROR_COPY, type TradingErrorCode } from './trading-errors';

describe('user-facing attribution failures', () => {
  it.each(['BUILDER_APPROVAL_STATUS', 'ATTRIBUTION_UNAVAILABLE'] as const)(
    '%s uses clear order guidance without exposing internal terms',
    (code: TradingErrorCode) => {
      const presentation = TRADING_ERROR_COPY[code];

      expect(presentation.title).toBe('Order not placed');
      expect(presentation.detail).toContain('No trade was placed');
      expect(presentation.action).toContain('cancel open orders');
      expect(`${presentation.title} ${presentation.detail} ${presentation.action}`)
        .not.toMatch(/builder|attribution|tagged session|polymarket|approval status/i);
    },
  );

  it('does not copy raw attribution diagnostics into the displayed error', () => {
    const error = normalizeTradingError(new Error('PerpsX builder attribution is unavailable; session token 0xsecret'));

    expect(error.message).toContain('Order not placed');
    expect(error.message).toContain('No trade was placed');
    expect(error.message).not.toContain('0xsecret');
    expect(error.message).not.toMatch(/builder attribution|session token/i);
  });
});
