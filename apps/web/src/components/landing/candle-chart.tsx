'use client';

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { Candle } from '@polyperp/shared';
import { fmtPrice } from '@/lib/format-market';

const AXIS_W = 64;

/**
 * Static candlestick chart for marketing surfaces, drawn as SVG from real
 * candles: no chart library, no animation loop. A dashed line marks the last
 * price, with the price axis on the right like the terminal.
 */
export const CandleChart = memo(function CandleChart({
  candles,
  height,
  priceDecimals = 2,
  maxCandles = 64,
  className,
}: {
  candles: Candle[];
  height: number;
  priceDecimals?: number;
  maxCandles?: number;
  className?: string;
}) {
  // Draw at the real pixel width so axis text is never stretched.
  const wrapRef = useRef<HTMLDivElement>(null);
  const [VIEW_W, setWidth] = useState(640);
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(200, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const model = useMemo(() => {
    const data = candles.filter((c) => c.high > 0 && c.low > 0).slice(-maxCandles);
    if (data.length < 2) return null;
    const hi = Math.max(...data.map((c) => c.high));
    const lo = Math.min(...data.map((c) => c.low));
    const pad = (hi - lo) * 0.08 || hi * 0.001;
    const top = hi + pad;
    const bottom = lo - pad;
    const plotW = VIEW_W - AXIS_W;
    const step = plotW / data.length;
    const bodyW = Math.max(1.5, step * 0.62);
    const y = (p: number) => ((top - p) / (top - bottom)) * height;
    const ticks = [0.15, 0.4, 0.65, 0.9].map((f) => top - (top - bottom) * f);
    const last = data[data.length - 1];
    return { data, step, bodyW, y, ticks, last, plotW };
  }, [candles, height, maxCandles, VIEW_W]);

  // One wrapper that is always mounted, so the ResizeObserver keeps watching it
  // when the loading state swaps to the chart.
  return (
    <div ref={wrapRef} className={className} style={{ height }} aria-hidden>
      {model ? <Plot model={model} width={VIEW_W} height={height} priceDecimals={priceDecimals} /> : (
        <div className="h-full w-full animate-pulse rounded-lg bg-white/[0.03]" />
      )}
    </div>
  );
});

type Model = {
  data: Candle[]; step: number; bodyW: number; y: (p: number) => number; ticks: number[]; last: Candle; plotW: number;
};

function Plot({ model, width: VIEW_W, height, priceDecimals }: { model: Model; width: number; height: number; priceDecimals: number }) {
  const { data, step, bodyW, y, ticks, last, plotW } = model;
  const lastUp = last.close >= last.open;
  return (
    <svg viewBox={`0 0 ${VIEW_W} ${height}`} width={VIEW_W} height={height} className="block">
      {ticks.map((t) => (
        <g key={t}>
          <line x1="0" x2={plotW} y1={y(t)} y2={y(t)} stroke="white" strokeOpacity="0.05" vectorEffect="non-scaling-stroke" />
          <text x={VIEW_W - 4} y={y(t) + 3.5} textAnchor="end" className="fill-white/35" style={{ fontSize: 10, fontFeatureSettings: '"tnum"' }}>
            {fmtPrice(t, priceDecimals)}
          </text>
        </g>
      ))}
      {data.map((c, i) => {
        const up = c.close >= c.open;
        const x = i * step + step / 2;
        const bodyTop = y(Math.max(c.open, c.close));
        const bodyH = Math.max(1, Math.abs(y(c.open) - y(c.close)));
        const color = up ? 'var(--color-green)' : 'var(--color-red)';
        return (
          <g key={c.time}>
            <line x1={x} x2={x} y1={y(c.high)} y2={y(c.low)} stroke={color} strokeOpacity="0.75" vectorEffect="non-scaling-stroke" />
            <rect x={x - bodyW / 2} y={bodyTop} width={bodyW} height={bodyH} fill={color} rx="0.5" />
          </g>
        );
      })}
      <line x1="0" x2={plotW} y1={y(last.close)} y2={y(last.close)} stroke={lastUp ? 'var(--color-green)' : 'var(--color-red)'}
        strokeOpacity="0.6" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
      <rect x={plotW + 2} y={y(last.close) - 8} width={AXIS_W - 2} height="16" rx="3" fill={lastUp ? 'var(--color-green)' : 'var(--color-red)'} />
      <text x={VIEW_W - 4} y={y(last.close) + 3.5} textAnchor="end" className={lastUp ? 'fill-black' : 'fill-white'}
        style={{ fontSize: 10, fontWeight: 600, fontFeatureSettings: '"tnum"' }}>
        {fmtPrice(last.close, priceDecimals)}
      </text>
    </svg>
  );
}
