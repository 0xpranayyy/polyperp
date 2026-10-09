'use client';

import { Spinner } from '@/components/ui';
import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import {
  LineStyle,
  createChart,
  ColorType,
  CrosshairMode,
  type IChartApi,
  type ISeriesApi,
  type CandlestickData,
  type UTCTimestamp,
} from 'lightweight-charts';
import type { Candle } from '@polyperp/shared';
import type { ChartLine } from '@/lib/trading-tools';

const CHART_GREEN = '#00e676';
const CHART_RED = '#ff5252';

const INTERVALS = [
  { id: '15m', label: '15m' },
  { id: '1h', label: '1H' },
  { id: '4h', label: '4H' },
  { id: '1d', label: '1D' },
] as const;

export type ChartInterval = (typeof INTERVALS)[number]['id'];

function toChartCandles(candles: Candle[]): CandlestickData<UTCTimestamp>[] {
  return candles.map((c) => ({
    time: Math.floor(c.time / 1000) as UTCTimestamp,
    open: c.open,
    high: c.high,
    low: c.low,
    close: c.close,
  }));
}

export function PriceChart({
  candles,
  symbol,
  interval,
  onIntervalChange,
  lines = [],
}: {
  candles: Candle[];
  symbol: string;
  interval: ChartInterval;
  onIntervalChange: (interval: ChartInterval) => void;
  compact?: boolean;
  /** Position entry, liquidation and resting-order price lines. */
  lines?: ChartLine[];
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const fitNextRef = useRef(true);
  const [hasData, setHasData] = useState(false);

  // Mount chart once per symbol — resize via ResizeObserver only (no remount blink)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    fitNextRef.current = true;
    setHasData(false);

    const chart = createChart(el, {
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor: '#666',
        fontSize: 11,
      },
      grid: {
        vertLines: { color: '#141414' },
        horzLines: { color: '#141414' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: '#333', labelBackgroundColor: '#1a1a1a' },
        horzLine: { color: '#333', labelBackgroundColor: '#1a1a1a' },
      },
      rightPriceScale: { borderColor: '#1a1a1a' },
      timeScale: { borderColor: '#1a1a1a', timeVisible: true, secondsVisible: false },
      width: el.clientWidth,
      height: el.clientHeight || 320,
    });

    const series = chart.addCandlestickSeries({
      upColor: CHART_GREEN,
      downColor: CHART_RED,
      borderUpColor: CHART_GREEN,
      borderDownColor: CHART_RED,
      wickUpColor: CHART_GREEN,
      wickDownColor: CHART_RED,
    });

    chartRef.current = chart;
    seriesRef.current = series;

    const ro = new ResizeObserver(() => {
      if (!chartRef.current || !el) return;
      chartRef.current.applyOptions({
        width: el.clientWidth,
        height: el.clientHeight,
      });
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
    };
  }, [symbol]);

  useEffect(() => {
    fitNextRef.current = true;
  }, [interval]);

  // Price lines: rebuilt when the set changes (keyed so live ticks do not churn them).
  const linesKey = lines.map((l) => `${l.title}@${l.price}`).join('|');
  useEffect(() => {
    const series = seriesRef.current;
    if (!series) return;
    const created = lines.map((l) => series.createPriceLine({
      price: l.price,
      color: l.color,
      lineWidth: 1,
      lineStyle: l.style === 'solid' ? LineStyle.Solid : l.style === 'dashed' ? LineStyle.Dashed : LineStyle.Dotted,
      axisLabelVisible: true,
      title: l.title,
    }));
    return () => { for (const pl of created) { try { series.removePriceLine(pl); } catch { /* chart already removed */ } } };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linesKey, symbol, hasData]);

  useEffect(() => {
    const series = seriesRef.current;
    const chart = chartRef.current;
    if (!series || !chart || candles.length === 0) return;

    series.setData(toChartCandles(candles));
    setHasData(true);

    if (fitNextRef.current) {
      chart.timeScale().fitContent();
      fitNextRef.current = false;
    }
  }, [candles]);

  const last = candles[candles.length - 1];
  const prev = candles[candles.length - 2];
  const change = last && prev ? last.close - prev.close : 0;
  const showLoader = !hasData && candles.length === 0;

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="terminal-panel-header shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-medium text-white truncate">{symbol}</span>
          {last && (
            <span className={clsx('text-micro tabular-nums', change >= 0 ? 'text-green' : 'text-red')}>
              {change >= 0 ? '+' : ''}{change.toFixed(2)}
            </span>
          )}
        </div>
        <div className="flex gap-0.5 p-0.5 bg-surface-3 rounded-lg border border-border shrink-0">
          {INTERVALS.map((iv) => (
            <button
              key={iv.id}
              type="button"
              onClick={() => onIntervalChange(iv.id)}
              className={clsx(
                'px-2.5 py-1.5 md:px-2 md:py-0.5 rounded-md text-xs md:text-micro font-medium',
                interval === iv.id ? 'bg-white text-black' : 'text-text-muted hover:text-white',
              )}
            >
              {iv.label}
            </button>
          ))}
        </div>
      </div>
      <div className="relative flex-1 min-h-0">
        {showLoader && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-surface">
            <Spinner size="md" />
          </div>
        )}
        <div ref={containerRef} className="absolute inset-0" />
      </div>
    </div>
  );
}
