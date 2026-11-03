import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('browser activity delivery', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal('window', { addEventListener: vi.fn() });
    vi.stubGlobal('document', { addEventListener: vi.fn(), visibilityState: 'visible' });
    vi.stubGlobal('crypto', { randomUUID: vi.fn(() => 'stable-event-id') });
  });

  afterEach(() => vi.unstubAllGlobals());

  it('retains a fill report after a failed request and removes it only after acknowledgement', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockResolvedValueOnce({ ok: true, status: 204 });
    vi.stubGlobal('fetch', fetch);
    const { flushActivity, trackFills } = await import('./activity-client');
    const fill = { id: 'venue-fill-1', side: 'buy', price: 12, size: 2, timestamp: new Date().toISOString() };

    trackFills('0x1111111111111111111111111111111111111111', [fill], () => 'BTC-USD');
    await flushActivity();
    await flushActivity();

    expect(fetch).toHaveBeenCalledTimes(2);
    const first = JSON.parse(fetch.mock.calls[0][1].body as string);
    const second = JSON.parse(fetch.mock.calls[1][1].body as string);
    expect(first.events[0]).toMatchObject({ type: 'order_filled', ref: 'fill:venue-fill-1:buy', eventId: 'stable-event-id' });
    expect(second).toEqual(first);

    // Once acknowledged, repeated account refreshes don't report the same fill again.
    trackFills('0x1111111111111111111111111111111111111111', [fill], () => 'BTC-USD');
    await flushActivity();
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
