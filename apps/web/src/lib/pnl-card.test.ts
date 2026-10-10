import { describe, expect, it } from 'vitest';
import { cardModel } from './pnl-card';

const opts = { hideAmounts: false, fmtPrice: (n: number) => n.toFixed(1), link: 'perpsx.xyz/r/ABC' };

describe('PnL card', () => {
  it('leads an open position with ROE and shows the dollar PnL below', () => {
    const m = cardModel('BTC-USD', { kind: 'open', side: 'long', entryPrice: 80000, markPrice: 82000, leverage: 10, pnl: 125.5, roePct: 25.04 }, opts);
    expect(m).toMatchObject({ sideLabel: 'LONG 10×', headline: '+25.04%', headlineTone: 'up', subline: '+$125.50 unrealized' });
    expect(m.stats).toEqual([{ label: 'Entry', value: '$80000.0' }, { label: 'Mark', value: '$82000.0' }]);
  });

  it('hides dollar amounts when asked', () => {
    const open = cardModel('BTC-USD', { kind: 'open', side: 'short', entryPrice: 1, markPrice: 1, leverage: 2, pnl: -3, roePct: -1.5 }, { ...opts, hideAmounts: true });
    expect(open).toMatchObject({ headline: '−1.50%', headlineTone: 'down', subline: null });
    const closed = cardModel('ETH-USD', { kind: 'closed', side: 'long', exitPrice: 3000, pnl: 42, timestamp: 0 }, { ...opts, hideAmounts: true });
    expect(closed).toMatchObject({ headline: 'Closed in profit', subline: null, sideLabel: 'LONG closed' });
  });

  it('shows realized PnL after fees for closed trades', () => {
    expect(cardModel('ETH-USD', { kind: 'closed', side: 'short', exitPrice: 3000, pnl: -1234.5, timestamp: 0 }, opts))
      .toMatchObject({ headline: '−$1,234.50', headlineTone: 'down', subline: 'Realized PnL after fees' });
  });
});
