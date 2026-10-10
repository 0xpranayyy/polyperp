'use client';

import { Spinner } from '@/components/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Minus, TrendingUp, Trash2 } from 'lucide-react';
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
import { bollinger, ema, sma, snapTime, type Point } from '@/lib/indicators';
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

const INDICATORS = [
  { id: 'ma20', label: 'MA 20', color: '#f5c542' },
  { id: 'ema50', label: 'EMA 50', color: '#7cc4ff' },
  { id: 'bb', label: 'BB 20', color: '#b39ddb' },
  { id: 'vol', label: 'Vol', color: '#555' },
] as const;
type IndicatorId = (typeof INDICATORS)[number]['id'];

type Drawing =
  | { kind: 'h'; price: number }
  | { kind: 't'; a: { time: number; price: number }; b: { time: number; price: number } };

const IND_KEY = 'px_chart_indicators';
const drawKey = (symbol: string) => `px_chart_drawings:${symbol}`;

function readJson<T>(key: string, fallback: T): T {
  try { const v = localStorage.getItem(key); return v ? (JSON.parse(v) as T) : fallback; } catch { return fallback; }
}
function writeJson(key: string, v: unknown) {
  try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* storage unavailable */ }
}

const toLine = (pts: Point[]) => pts.map((p) => ({ time: p.time as UTCTimestamp, value: p.value }));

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
  const [indicators, setIndicators] = useState<IndicatorId[]>([]);
  const [drawings, setDrawings] = useState<Drawing[]>([]);
  const [tool, setTool] = useState<'h' | 't' | null>(null);
  const [pending, setPending] = useState<{ time: number; price: number } | null>(null);
  const toolRef = useRef(tool);
  const pendingRef = useRef(pending);
  toolRef.current = tool;
  pendingRef.current = pending;

  useEffect(() => { setIndicators(readJson<IndicatorId[]>(IND_KEY, [])); }, []);
  useEffect(() => { setDrawings(readJson<Drawing[]>(drawKey(symbol), [])); setTool(null); setPending(null); }, [symbol]);
  const saveDrawings = useCallback((next: Drawing[]) => { setDrawings(next); writeJson(drawKey(symbol), next); }, [symbol]);
  const toggleIndicator = (id: IndicatorId) => setIndicators((cur) => {
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    writeJson(IND_KEY, next);
    return next;
  });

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

    // Native clicks on the plot area (not the price or time axis).
    const onClick = (e: MouseEvent) => {
      const mode = toolRef.current;
      if (!mode) return;
      const rect = el.getBoundingClientRect();
      const point = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      if (point.x > chart.timeScale().width() || point.y > rect.height - chart.timeScale().height()) return;
      const raw = series.coordinateToPrice(point.y);
      if (raw == null) return;
      const price = Number(raw.toPrecision(6));
      if (mode === 'h') {
        setDrawings((cur) => { const next = [...cur, { kind: 'h' as const, price }]; writeJson(drawKey(symbol), next); return next; });
        setTool(null);
        return;
      }
      const time = chart.timeScale().coordinateToTime(point.x) as number | null;
      if (time == null) return;
      const first = pendingRef.current;
      if (!first) { setPending({ time, price }); return; }
      if (first.time !== time) {
        const [a, b] = first.time < time ? [first, { time, price }] : [{ time, price }, first];
        setDrawings((cur) => { const next = [...cur, { kind: 't' as const, a, b }]; writeJson(drawKey(symbol), next); return next; });
      }
      setPending(null);
      setTool(null);
    };
    el.addEventListener('click', onClick);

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
      el.removeEventListener('click', onClick);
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

  // Indicators: series are created when the selection changes; live candle
  // updates only replace their data.
  const indKey = indicators.join(',');
  const indSeriesRef = useRef<{ id: IndicatorId; series: ISeriesApi<'Line' | 'Histogram'>[] }[]>([]);
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const line = (color: string, dashed = false) => chart.addLineSeries({ color, lineWidth: 1, lineStyle: dashed ? LineStyle.Dashed : LineStyle.Solid, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
    indSeriesRef.current = indicators.map((id) => {
      const color = INDICATORS.find((i) => i.id === id)!.color;
      if (id === 'bb') return { id, series: [line(color, true), line(color), line(color, true)] };
      if (id === 'vol') {
        const h = chart.addHistogramSeries({ priceFormat: { type: 'volume' }, priceScaleId: 'vol', priceLineVisible: false, lastValueVisible: false });
        h.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
        return { id, series: [h] };
      }
      return { id, series: [line(color)] };
    });
    const created = indSeriesRef.current;
    return () => {
      for (const g of created) for (const x of g.series) { try { chart.removeSeries(x); } catch { /* chart already removed */ } }
      indSeriesRef.current = [];
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [indKey, symbol]);

  useEffect(() => {
    if (candles.length === 0) return;
    const bars = candles.map((c) => ({ time: Math.floor(c.time / 1000), close: c.close }));
    for (const g of indSeriesRef.current) {
      if (g.id === 'ma20') g.series[0].setData(toLine(sma(bars, 20)));
      if (g.id === 'ema50') g.series[0].setData(toLine(ema(bars, 50)));
      if (g.id === 'bb') { const b = bollinger(bars, 20, 2); g.series[0].setData(toLine(b.upper)); g.series[1].setData(toLine(b.middle)); g.series[2].setData(toLine(b.lower)); }
      if (g.id === 'vol') g.series[0].setData(candles.map((c) => ({ time: Math.floor(c.time / 1000) as UTCTimestamp, value: c.volume, color: c.close >= c.open ? 'rgba(0,230,118,0.28)' : 'rgba(255,82,82,0.28)' })));
    }
  }, [candles, indKey, symbol]);

  // Drawings: horizontal lines are price lines; trendlines are 2-point line
  // series anchored to the nearest bars of the current interval.
  const barTimesKey = candles.length ? `${candles[0].time}:${candles[candles.length - 1].time}:${candles.length}` : '';
  useEffect(() => {
    const chart = chartRef.current;
    const series = seriesRef.current;
    if (!chart || !series || !hasData) return;
    const times = candles.map((c) => Math.floor(c.time / 1000));
    const lines = drawings.filter((d) => d.kind === 'h').map((d) => series.createPriceLine({
      price: (d as { price: number }).price, color: '#e0e0e0', lineWidth: 1, lineStyle: LineStyle.Solid, axisLabelVisible: true, title: '',
    }));
    const trends: ISeriesApi<'Line'>[] = [];
    for (const d of drawings) {
      if (d.kind !== 't') continue;
      const ta = snapTime(times, d.a.time);
      const tb = snapTime(times, d.b.time);
      if (ta == null || tb == null || ta === tb) continue;
      const s = chart.addLineSeries({ color: '#e0e0e0', lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
      s.setData([{ time: ta as UTCTimestamp, value: d.a.price }, { time: tb as UTCTimestamp, value: d.b.price }]);
      trends.push(s);
    }
    return () => {
      for (const pl of lines) { try { series.removePriceLine(pl); } catch { /* removed */ } }
      for (const s of trends) { try { chart.removeSeries(s); } catch { /* removed */ } }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawings, barTimesKey, hasData, symbol]);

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
      <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-border px-2 py-1 text-micro [scrollbar-width:none]">
        {INDICATORS.map((ind) => {
          const on = indicators.includes(ind.id);
          return (
            <button key={ind.id} type="button" aria-pressed={on} onClick={() => toggleIndicator(ind.id)}
              className={clsx('flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 font-medium transition-colors focus-ring', on ? 'bg-white/[0.08] text-white' : 'text-text-dim hover:text-white')}>
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: on ? ind.color : 'currentColor', opacity: on ? 1 : 0.5 }} />
              {ind.label}
            </button>
          );
        })}
        <span className="mx-1 h-4 w-px shrink-0 bg-border" aria-hidden="true" />
        {([['h', 'Horizontal line', Minus], ['t', 'Trendline', TrendingUp]] as const).map(([id, label, Icon]) => (
          <button key={id} type="button" aria-pressed={tool === id} aria-label={label} title={label}
            onClick={() => { setTool(tool === id ? null : id); setPending(null); }}
            className={clsx('flex h-6 w-7 shrink-0 items-center justify-center rounded-md transition-colors focus-ring', tool === id ? 'bg-white text-black' : 'text-text-dim hover:text-white')}>
            <Icon aria-hidden="true" size={13} />
          </button>
        ))}
        {drawings.length > 0 && (
          <button type="button" aria-label="Clear drawings" title="Clear drawings" onClick={() => saveDrawings([])}
            className="flex h-6 shrink-0 items-center gap-1 rounded-md px-1.5 text-text-dim transition-colors hover:text-white focus-ring">
            <Trash2 aria-hidden="true" size={12} />{drawings.length}
          </button>
        )}
        {tool && (
          <span className="ml-auto shrink-0 pl-2 text-text-muted" role="status">
            {tool === 'h' ? 'Click a price to place the line' : pending ? 'Click the second point' : 'Click the first point'}
          </span>
        )}
      </div>
      <div className={clsx('relative flex-1 min-h-0', tool && 'cursor-crosshair')}>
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
