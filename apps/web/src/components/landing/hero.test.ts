import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { heroLineGeometry } from './hero';
import { CandleChart } from './candle-chart';

describe('heroLineGeometry', () => {
  it('returns deterministic geometry and the requested bounded line count', () => {
    expect(heroLineGeometry(7)).toEqual(heroLineGeometry(7));
    expect(heroLineGeometry(7)).toHaveLength(7);
  });

  it('clamps counts to its supported range', () => {
    expect(heroLineGeometry(0)).toHaveLength(0);
    expect(heroLineGeometry(1)).toHaveLength(1);
    expect(heroLineGeometry(500)).toHaveLength(160);
  });
});

describe('CandleChart sparse input', () => {
  it('renders its loading placeholder for empty and single-candle input', () => {
    const empty = renderToStaticMarkup(createElement(CandleChart, { candles: [], height: 200 }));
    const single = renderToStaticMarkup(createElement(CandleChart, {
      candles: [{ time: 1, open: 10, high: 12, low: 9, close: 11, volume: 4 }], height: 200,
    }));
    expect(empty).toContain('Candlestick chart loading');
    expect(single).toContain('Candlestick chart loading');
  });
});
