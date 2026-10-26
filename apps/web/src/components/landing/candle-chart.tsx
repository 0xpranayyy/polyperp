'use client';

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { Candle } from '@polyperp/shared';
import { fmtPrice } from '@/lib/format-market';

const AXIS_W = 64;
/** Share of the height given to volume bars along the bottom. */
const VOL_SHARE = 0.16;

type Model = {
  data: Candle[];
  step: number;
  bodyW: number;
  y: (p: number) => number;
  vy: (v: number) => number;
  ticks: number[];
  last: Candle;
  plotW: number;
};

/**
 * Candlestick chart for marketing surfaces, drawn as SVG from real candles: no
 * chart library and no animation loop. Volume runs along the bottom, a dashed
 * line marks the last price, and pointing at the chart shows a crosshair and
 * reports the candle under it through `onHover`.
 */
export const CandleChart = memo(function CandleChart({
  candles,
  height,
  priceDecimals = 2,
  maxCandles = 64,
  className,
  onHover,
}: {
  candles: Candle[];
  height: number;
  priceDecimals?: number;
  maxCandles?: number;
  className?: string;
  onHover?: (candle: Candle | null) => void;
}) {
  // Draw at the real pixel width so axis text is never stretched.
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(200, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const model = useMemo<Model | null>(() => {
    const data = candles.filter((c) => c.high > 0 && c.low > 0).slice(-maxCandles);
    if (data.length < 2) return null;
    const priceH = height * (1 - VOL_SHARE);
    const hi = Math.max(...data.map((c) => c.high));
    const lo = Math.min(...data.map((c) => c.low));
    const pad = (hi - lo) * 0.08 || hi * 0.001;
    const top = hi + pad;
    const bottom = lo - pad;
    const plotW = width - AXIS_W;
    const step = plotW / data.length;
    const bodyW = Math.max(1.5, step * 0.62);
    const y = (p: number) => ((top - p) / (top - bottom)) * (priceH - 8) + 4;
    const maxVol = Math.max(1e-9, ...data.map((c) => c.volume || 0));
    const vy = (v: number) => height - (Math.max(0, v) / maxVol) * height * VOL_SHARE * 0.9;
    const ticks = [0.12, 0.38, 0.64, 0.9].map((f) => top - (top - bottom) * f);
    return { data, step, bodyW, y, vy, ticks, last: data[data.length - 1], plotW };
  }, [candles, height, maxCandles, width]);

  // One wrapper that is always mounted, so the ResizeObserver keeps watching it
  // when the loading state swaps to the chart.
  return (
    <div ref={wrapRef} className={className} style={{ height }} role="img"
      aria-label={model ? 'Candlestick price chart with volume' : 'Candlestick chart loading'}>
      {model ? (
        <Plot model={model} width={width} height={height} priceDecimals={priceDecimals} onHover={onHover} />
      ) : (
        <div className="h-full w-full animate-pulse rounded-lg bg-white/[0.03]" aria-hidden />
      )}
    </div>
  );
});

function Plot({ model, width, height, priceDecimals, onHover }: {
  model: Model; width: number; height: number; priceDecimals: number; onHover?: (c: Candle | null) => void;
}) {
  const { data, step, bodyW, y, vy, ticks, last, plotW } = model;
  const [hover, setHover] = useState<number | null>(null);
  const lastUp = last.close >= last.open;
  const lastColor = lastUp ? 'var(--color-green)' : 'var(--color-red)';

  const leave = () => { setHover(null); onHover?.(null); };
  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left;
    if (x > plotW) { leave(); return; }
    const i = Math.max(0, Math.min(data.length - 1, Math.floor(x / step)));
    setHover(i);
    onHover?.(data[i]);
  };

  const hx = hover != null ? hover * step + step / 2 : null;
  const hc = hover != null ? data[hover] : null;

  return (
    <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} className="block cursor-crosshair touch-pan-y"
      onPointerMove={move} onPointerLeave={leave} aria-hidden>
      {ticks.map((t) => (
        <g key={t}>
          <line x1="0" x2={plotW} y1={y(t)} y2={y(t)} stroke="white" strokeOpacity="0.05" />
          <text x={width - 4} y={y(t) + 3.5} textAnchor="end" fill="rgba(255,255,255,0.35)" style={{ fontSize: 10, fontFeatureSettings: '"tnum"' }}>
            {fmtPrice(t, priceDecimals)}
          </text>
        </g>
      ))}

      {data.map((c, i) => {
        const up = c.close >= c.open;
        const x = i * step + step / 2;
        const color = up ? 'var(--color-green)' : 'var(--color-red)';
        return (
          <g key={c.time} opacity={hover != null && hover !== i ? 0.5 : 1}>
            <rect x={x - bodyW / 2} y={vy(c.volume)} width={bodyW} height={height - vy(c.volume)} fill={color} opacity="0.22" />
            <line x1={x} x2={x} y1={y(c.high)} y2={y(c.low)} stroke={color} strokeOpacity="0.8" />
            <rect x={x - bodyW / 2} y={y(Math.max(c.open, c.close))} width={bodyW}
              height={Math.max(1, Math.abs(y(c.open) - y(c.close)))} fill={color} rx="0.5" />
          </g>
        );
      })}

      <line x1="0" x2={plotW} y1={y(last.close)} y2={y(last.close)} stroke={lastColor} strokeOpacity="0.55" strokeDasharray="3 3" />
      <rect x={plotW + 2} y={y(last.close) - 8} width={AXIS_W - 2} height="16" rx="3" fill={lastColor} />
      <text x={width - 4} y={y(last.close) + 3.5} textAnchor="end" fill={lastUp ? '#000' : '#fff'}
        style={{ fontSize: 10, fontWeight: 600, fontFeatureSettings: '"tnum"' }}>
        {fmtPrice(last.close, priceDecimals)}
      </text>

      {hx != null && hc && (
        <g pointerEvents="none">
          <line x1={hx} x2={hx} y1="0" y2={height} stroke="white" strokeOpacity="0.25" strokeDasharray="2 3" />
          <line x1="0" x2={plotW} y1={y(hc.close)} y2={y(hc.close)} stroke="white" strokeOpacity="0.18" strokeDasharray="2 3" />
          <rect x={plotW + 2} y={y(hc.close) - 8} width={AXIS_W - 2} height="16" rx="3" fill="#2a2a2a" />
          <text x={width - 4} y={y(hc.close) + 3.5} textAnchor="end" fill="#fff" style={{ fontSize: 10, fontFeatureSettings: '"tnum"' }}>
            {fmtPrice(hc.close, priceDecimals)}
          </text>
        </g>
      )}
    </svg>
  );
}
