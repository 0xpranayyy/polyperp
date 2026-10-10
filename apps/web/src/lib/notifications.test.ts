import { describe, expect, it } from 'vitest';
import { describeNotification, mergeNotifications, toAppNotification } from './notifications';

const fmt = (n: number) => n.toFixed(1);

describe('notifications', () => {
  it('normalises REST entries and WS payloads', () => {
    const rest = toAppNotification({ notification: { id: 'a', type: 'position_closed', instrumentId: 6, side: 'buy', size: '0.5', avgPrice: '82000', pnl: '12.5' }, readAt: null, ts: 1000 });
    expect(rest).toMatchObject({ id: 'a', ts: 1000, read: false, instrumentId: 6 });
    const ws = toAppNotification({ id: 'b', type: 'liquidation_warning', instrumentId: 6, markPrice: '75000', liquidationPrice: '74000' }, 2000);
    expect(ws).toMatchObject({ id: 'b', ts: 2000, read: false });
    expect(toAppNotification({ foo: 1 })).toBeNull();
  });

  it('describes each type in plain words', () => {
    const closed = describeNotification(toAppNotification({ notification: { id: 'a', type: 'position_closed', side: 'buy', size: '0.5', avgPrice: '82000', pnl: '-4.2', orderType: 'stop_loss' }, ts: 1 })!, 'BTC-USD', fmt);
    expect(closed).toEqual({ title: 'Long BTC-USD closed by stop loss', body: '0.5 at $82000.0 · PnL −$4.20', tone: 'bad' });
    const warn = describeNotification(toAppNotification({ id: 'b', type: 'liquidation_warning', markPrice: '75000', liquidationPrice: '74000' })!, 'BTC-USD', fmt);
    expect(warn.title).toBe('Liquidation warning on BTC-USD');
    expect(warn.body).toBe('Mark $75000.0 · liquidation $74000.0');
    const liq = describeNotification(toAppNotification({ id: 'c', type: 'position_liquidated', side: 'sell', sizeClosed: '2', pnl: null, viaBackstop: true })!, 'ETH-USD', fmt);
    expect(liq).toMatchObject({ title: 'Short ETH-USD liquidated', body: '2 closed · via backstop', tone: 'bad' });
  });

  it('merges without duplicates, keeps read state, newest first', () => {
    const a = toAppNotification({ notification: { id: 'a', type: 'position_opened' }, readAt: 5, ts: 1 })!;
    const b = toAppNotification({ notification: { id: 'b', type: 'position_opened' }, readAt: null, ts: 3 })!;
    const aAgain = { ...a, read: false };
    const merged = mergeNotifications([a], [b, aAgain]);
    expect(merged.map((n) => n.id)).toEqual(['b', 'a']);
    expect(merged.find((n) => n.id === 'a')!.read).toBe(true);
  });
});
