import { describe, expect, it } from 'vitest';
import { dueAlerts, parseSyncedAlerts, RECENT_TRIGGER_MS } from './alerts';

const base = { marketId: '6', symbol: 'BTC-USD', createdAt: 0 };

describe('price alert emails', () => {
  it('drops malformed synced alerts', () => {
    expect(parseSyncedAlerts([{ id: 'a', ...base, price: 1, direction: 'above', triggeredAt: null }, { id: 'b' }, null, 'x'])).toHaveLength(1);
    expect(parseSyncedAlerts('nope')).toEqual([]);
  });

  it('emails alerts that are hit now, or that the browser fired recently', () => {
    const now = 10 * RECENT_TRIGGER_MS;
    const alerts = parseSyncedAlerts([
      { id: 'hit', ...base, price: 80_000, direction: 'above', triggeredAt: null },
      { id: 'miss', ...base, price: 90_000, direction: 'above', triggeredAt: null },
      { id: 'below', ...base, price: 85_000, direction: 'below', triggeredAt: null },
      { id: 'fired-recently', ...base, price: 1, direction: 'above', triggeredAt: now - 1000 },
      { id: 'fired-long-ago', ...base, price: 1, direction: 'above', triggeredAt: now - RECENT_TRIGGER_MS - 1 },
      { id: 'no-market', ...base, marketId: '99', price: 1, direction: 'above', triggeredAt: null },
    ]);
    expect(dueAlerts(alerts, new Map([['6', 82_000]]), now).map((d) => d.alert.id)).toEqual(['hit', 'below', 'fired-recently']);
  });
});
