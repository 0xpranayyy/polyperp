import { describe, expect, it } from 'vitest';
import { bollinger, depthCurve, ema, sma, snapTime } from './indicators';

const bars = [1, 2, 3, 4, 5, 6].map((close, i) => ({ time: i, close }));

describe('indicators', () => {
  it('sma starts once the window is full', () => {
    expect(sma(bars, 3)).toEqual([{ time: 2, value: 2 }, { time: 3, value: 3 }, { time: 4, value: 4 }, { time: 5, value: 5 }]);
    expect(sma(bars, 10)).toEqual([]);
  });

  it('ema is seeded with the sma and weights recent closes', () => {
    const e = ema(bars, 3);
    expect(e[0]).toEqual({ time: 2, value: 2 });
    expect(e[1].value).toBeCloseTo(3); // 4*0.5 + 2*0.5
    expect(e[3].value).toBeCloseTo(5);
    expect(ema(bars, 7)).toEqual([]);
  });

  it('bollinger bands are symmetric around the sma', () => {
    const b = bollinger([2, 4, 4, 4, 5, 5, 7, 9].map((close, i) => ({ time: i, close })), 8, 2);
    expect(b.middle[0].value).toBe(5);
    expect(b.upper[0].value).toBe(9); // population sd = 2
    expect(b.lower[0].value).toBe(1);
  });
});

describe('depth', () => {
  it('accumulates from the touch outward and drops empty levels', () => {
    expect(depthCurve([{ price: 99, size: 2 }, { price: 100, size: 1 }, { price: 98, size: 0 }], 'bid'))
      .toEqual([{ price: 100, total: 1 }, { price: 99, total: 3 }]);
    expect(depthCurve([{ price: 102, size: 2 }, { price: 101, size: 1 }], 'ask'))
      .toEqual([{ price: 101, total: 1 }, { price: 102, total: 3 }]);
  });

  it('snaps drawing anchors to the nearest bar', () => {
    expect(snapTime([0, 60, 120], 100)).toBe(120);
    expect(snapTime([], 5)).toBeNull();
  });
});
