import { describe, expect, it } from 'vitest';
import { cardModel, priceMovePct, type CardInput } from './pnl-card';

const opts = { hideAmounts: false, fmtPrice: (n: number) => n.toFixed(1), site: 'perpsxdex.xyz', trader: '0xAbCd…1234' };
const open: CardInput = { kind: 'open', side: 'long', leverage: 10, marginMode: 'isolated', entryPrice: 80000, markPrice: 82000, size: 0.25, pnl: 500, roePct: 25.04, asOf: Date.UTC(2026, 9, 11, 9, 30) };

describe('PnL card', () => {
  it('leads an open position with the venue ROE and shows PnL, entry, mark and size', () => {
    const m = cardModel('BTC-USD', open, opts);
    expect(m).toMatchObject({ symbol: 'BTC', side: 'long', tags: ['10×', 'Isolated'], headlineLabel: 'ROE', headline: '+25.04%', headlineTone: 'up', subline: '+$500.00 unrealized PnL' });
    expect(m.stats).toEqual([
      { label: 'Entry price', value: '$80000.0' },
      { label: 'Mark price', value: '$82000.0' },
      { label: 'Size', value: '0.25 BTC' },
    ]);
    expect(m.time).toBe('Oct 11, 2026, 09:30 UTC');
  });

  it('keeps the referral code off shared card models', () => {
    const who = { site: 'perpsxdex.xyz', trader: '0xAbCd…1234' };
    for (const model of [
      cardModel('BTC-USD', open, opts),
      cardModel('ETH-USD', { kind: 'closed', side: 'long', entryPrice: 1, exitPrice: 2, size: 1, pnl: 1, timestamp: 0 }, opts),
      cardModel('ETH-USD', { kind: 'closed', side: 'long', entryPrice: 1, exitPrice: 2, size: 1, pnl: 1, timestamp: 0 }, { ...opts, hideAmounts: true }),
    ]) {
      expect(model).toMatchObject(who);
      expect(model).not.toHaveProperty('referralCode');
    }
  });

  it('keeps verified handles or masked addresses on the exported card model and supports hiding identity', () => {
    expect(cardModel('BTC-USD', open, { ...opts, trader: '@market-maker' }).trader).toBe('@market-maker');
    expect(cardModel('BTC-USD', open, { ...opts, trader: '0x7A3f…91C2' }).trader).toBe('0x7A3f…91C2');
    expect(cardModel('BTC-USD', open, { ...opts, trader: null }).trader).toBeNull();
  });

  it('falls back to dollar PnL when the venue reports no ROE', () => {
    expect(cardModel('BTC-USD', { ...open, roePct: null, pnl: -12.5 }, opts)).toMatchObject({ headlineLabel: 'Unrealized PnL', headline: '−$12.50', headlineTone: 'down', subline: null });
  });

  it('hides dollar amounts and size when asked', () => {
    const m = cardModel('BTC-USD', { ...open, side: 'short', marginMode: 'cross', roePct: -1.5, pnl: -3 }, { ...opts, hideAmounts: true });
    expect(m).toMatchObject({ headline: '−1.50%', headlineTone: 'down', subline: null, tags: ['10×', 'Cross'] });
    expect(m.stats.map((s) => s.label)).toEqual(['Entry price', 'Mark price']);
  });

  it('shows realized PnL after fees, entry and exit for closed trades', () => {
    const m = cardModel('ETH-USD', { kind: 'closed', side: 'short', entryPrice: 3000, exitPrice: 2700, size: 2, pnl: 594.2, timestamp: 0 }, opts);
    expect(m).toMatchObject({ tags: ['Closed'], headlineLabel: 'Realized PnL', headline: '+$594.20', headlineTone: 'up', subline: '+10.00% price move · PnL after fees' });
    expect(m.stats).toEqual([
      { label: 'Entry price', value: '$3000.0' },
      { label: 'Exit price', value: '$2700.0' },
      { label: 'Size', value: '2 ETH' },
    ]);
  });

  it('leads a hidden closed trade with the price move, and marks liquidations', () => {
    const m = cardModel('ETH-USD', { kind: 'closed', side: 'long', entryPrice: 3000, exitPrice: 2850, size: 1, pnl: -151, timestamp: 0, liquidated: true }, { ...opts, hideAmounts: true });
    expect(m).toMatchObject({ tags: ['Liquidated'], headlineLabel: 'Price move', headline: '−5.00%', headlineTone: 'down', subline: null });
  });

  it('says only profit or loss when a hidden closed trade has no entry price', () => {
    expect(cardModel('ETH-USD', { kind: 'closed', side: 'long', entryPrice: null, exitPrice: 3000, size: 1, pnl: 42, timestamp: 0 }, { ...opts, hideAmounts: true }))
      .toMatchObject({ headline: 'Closed in profit', headlineLabel: 'Result' });
  });

  it('measures the price move in the position’s favour', () => {
    expect(priceMovePct('long', 100, 110)).toBeCloseTo(10);
    expect(priceMovePct('short', 100, 110)).toBeCloseTo(-10);
  });
});
