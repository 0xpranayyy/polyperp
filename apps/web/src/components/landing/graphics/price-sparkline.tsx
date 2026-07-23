'use client';

import { useRef } from 'react';
import clsx from 'clsx';
import type { Candle } from '@polyperp/shared';

function buildPath(candles: Candle[], width: number, height: number) {
  const slice = candles.slice(-48);
  if (slice.length < 2) return null;

  const closes = slice.map((c) => c.close);
  const min = Math.min(...closes);
  const max = Math.max(...closes);
  const range = max - min || 1;
  const pad = 4;

  const points = closes.map((close, i) => {
    const x = (i / (closes.length - 1)) * width;
    const y = pad + (height - pad * 2) - ((close - min) / range) * (height - pad * 2);
    return { x, y };
  });

  const line = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const area = `${line} L${width},${height} L0,${height} Z`;
  const up = closes[closes.length - 1] >= closes[0];

  return { line, area, up, last: points[points.length - 1] };
}

export function PriceSparkline({
  candles,
  id,
  height = 64,
  className,
  showGrid = false,
}: {
  candles: Candle[];
  id: string;
  height?: number;
  className?: string;
  showGrid?: boolean;
}) {
  const width = 400;
  const data = buildPath(candles, width, height);
  const lastGood = useRef<NonNullable<ReturnType<typeof buildPath>> | null>(null);
  if (data) lastGood.current = data;
  const show = data ?? lastGood.current;

  if (!show) {
    return (
      <div
        className={clsx('rounded-lg bg-white/[0.02] animate-pulse', className)}
        style={{ height }}
        aria-hidden
      />
    );
  }

  const color = show.up ? '#00e676' : '#ff5252';

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className={clsx('w-full', className)}
      style={{ height }}
      preserveAspectRatio="none"
      aria-hidden
    >
      <defs>
        <linearGradient id={`${id}-fill`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.28" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
        <filter id={`${id}-glow`}>
          <feGaussianBlur stdDeviation="1.5" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      {showGrid &&
        [0.25, 0.5, 0.75].map((f) => (
          <line
            key={f}
            x1="0"
            y1={height * f}
            x2={width}
            y2={height * f}
            stroke="white"
            strokeOpacity="0.05"
          />
        ))}
      <path d={show.area} fill={`url(#${id}-fill)`} />
      <path
        d={show.line}
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        filter={`url(#${id}-glow)`}
        vectorEffect="non-scaling-stroke"
      />
      <circle cx={show.last.x} cy={show.last.y} r="3" fill={color} />
    </svg>
  );
}
