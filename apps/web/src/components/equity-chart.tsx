'use client';

import { Spinner } from '@/components/ui';
import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import {
  createChart,
  ColorType,
  CrosshairMode,
  type IChartApi,
  type ISeriesApi,
  type AreaData,
  type UTCTimestamp,
} from 'lightweight-charts';

const CHART_GREEN = '#00e676';
const CHART_RED = '#ff5252';

export const EQUITY_RANGES = [
  { id: '7d', label: '7D', days: 7, interval: '1h' as const },
  { id: '30d', label: '30D', days: 30, interval: '4h' as const },
  { id: '90d', label: '90D', days: 90, interval: '1d' as const },
] as const;

export type EquityRange = (typeof EQUITY_RANGES)[number]['id'];
export const rangeToQuery = (range: EquityRange) => {
  const r = EQUITY_RANGES.find((x) => x.id === range) ?? EQUITY_RANGES[0];
  return { days: r.days, interval: r.interval };
};

function toAreaData(points: { timestamp: number; equity: number }[]): AreaData<UTCTimestamp>[] {
  return points.map((p) => ({
    time: Math.floor(p.timestamp / 1000) as UTCTimestamp,
    value: p.equity,
  }));
}

export function EquityChart({
  points,
  loading,
  range,
  onRangeChange,
  bare = false,
}: {
  points: { timestamp: number; equity: number }[];
  loading: boolean;
  range: EquityRange;
  onRangeChange: (range: EquityRange) => void;
  /** Chart only; the host renders its own title and range control. */
  bare?: boolean;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<'Area'> | null>(null);
  const [hasRendered, setHasRendered] = useState(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chart = createChart(el, {
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor: '#666',
        fontSize: 11,
      },
      grid: {
        vertLines: { visible: false },
        horzLines: { color: 'rgba(255,255,255,0.04)' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: '#333', labelBackgroundColor: '#1a1a1a' },
        horzLine: { color: '#333', labelBackgroundColor: '#1a1a1a' },
      },
      rightPriceScale: { borderVisible: false },
      timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false },
      width: el.clientWidth,
      height: el.clientHeight || 240,
    });

    const series = chart.addAreaSeries({
      lineColor: CHART_GREEN,
      topColor: 'rgba(0, 230, 118, 0.16)',
      bottomColor: 'rgba(0, 230, 118, 0)',
      lineWidth: 2,
      priceLineVisible: false,
    });

    chartRef.current = chart;
    seriesRef.current = series;

    const ro = new ResizeObserver(() => {
      if (!chartRef.current || !el) return;
      chartRef.current.applyOptions({ width: el.clientWidth, height: el.clientHeight });
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
    };
  }, []);

  useEffect(() => {
    const series = seriesRef.current;
    const chart = chartRef.current;
    if (!series || !chart) return;

    if (points.length === 0) {
      series.setData([]);
      setHasRendered(false);
      return;
    }

    const data = toAreaData(points);
    const first = data[0]!.value;
    const last = data[data.length - 1]!.value;
    const positive = last >= first;
    series.applyOptions({
      lineColor: positive ? CHART_GREEN : CHART_RED,
      topColor: positive ? 'rgba(0, 230, 118, 0.16)' : 'rgba(255, 82, 82, 0.16)',
      bottomColor: positive ? 'rgba(0, 230, 118, 0)' : 'rgba(255, 82, 82, 0)',
    });
    series.setData(data);
    chart.timeScale().fitContent();
    setHasRendered(true);
  }, [points]);

  const showEmpty = !loading && points.length === 0;

  return (
    <div className="flex flex-col h-full min-h-0">
      {!bare && <div className="terminal-panel-header shrink-0">
        <span className="text-xs font-medium text-white">Equity</span>
        <div className="flex gap-0.5 p-0.5 bg-surface-3 rounded-lg border border-border shrink-0">
          {EQUITY_RANGES.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => onRangeChange(r.id)}
              className={clsx(
                'px-2 py-0.5 rounded-md text-micro font-medium',
                range === r.id ? 'bg-white/[0.1] text-white' : 'text-text-muted hover:text-white',
              )}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>}
      <div className="relative flex-1 min-h-0">
        {loading && (
          <div className="absolute inset-0 z-10 flex items-center justify-center">
            <Spinner size="md" />
          </div>
        )}
        {showEmpty && (
          <div className="absolute inset-0 z-10 flex items-center justify-center">
            <p className="text-xs text-text-dim">No equity history yet — account value will chart after activity.</p>
          </div>
        )}
        <div ref={containerRef} className={clsx('absolute inset-0', !hasRendered && 'opacity-0')} />
      </div>
    </div>
  );
}
