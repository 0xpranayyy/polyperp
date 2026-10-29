'use client';

import { Spinner } from '@/components/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Crosshair, Maximize2, Minimize2, Minus, SlidersHorizontal, TrendingUp, Trash2, X } from 'lucide-react';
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
import { bollinger, ema, macd, rsi, sma, snapTime, type Point } from '@/lib/indicators';
import { notifyPrefsChanged } from '@/lib/cloud-sync';
import type { ChartDataStatus } from '@/lib/chart-data';
import type { Candle } from '@polyperp/shared';
import type { ChartLine } from '@/lib/trading-tools';

const CHART_GREEN = '#00e676';
const CHART_RED = '#ff5252';

const INTERVALS = [
  { id: '1m', label: '1m' },
  { id: '5m', label: '5m' },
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
  { id: 'rsi', label: 'RSI 14', color: '#ce93d8' },
  { id: 'macd', label: 'MACD', color: '#4dd0e1' },
] as const;
const OSC_H = 0.18;
const VOL_H = 0.12;

/** Vertical layout as scale margins: oscillators at the bottom, volume above them, candles on top. */
function layoutFor(ids: string[]) {
  const osc = ids.filter((i) => i === 'rsi' || i === 'macd');
  const margins: Record<string, { top: number; bottom: number }> = {};
  osc.forEach((id, i) => { const bottom = i * OSC_H; margins[id] = { top: 1 - bottom - OSC_H + 0.02, bottom }; });
  const oscTotal = osc.length * OSC_H;
  if (ids.includes('vol')) margins.vol = { top: 1 - oscTotal - VOL_H, bottom: oscTotal };
  const reserved = oscTotal + (ids.includes('vol') && osc.length ? VOL_H : 0);
  return { margins, candleBottom: Math.max(0.08, reserved + 0.04) };
}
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
  notifyPrefsChanged(key === IND_KEY ? 'indicators' : 'drawings');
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
  dataStatus = 'ready',
  dataError = null,
  onRetry,
  onToggleFullscreen,
  dragHandle,
  isFullscreen = false,
  lines = [],
}: {
  candles: Candle[];
  symbol: string;
  interval: ChartInterval;
  onIntervalChange: (interval: ChartInterval) => void;
  dataStatus?: ChartDataStatus;
  dataError?: 'rate-limited' | 'unavailable' | null;
  onRetry?: () => void;
  onToggleFullscreen?: () => void;
  dragHandle?: ReactNode;
  isFullscreen?: boolean;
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
  const [toolsOpen, setToolsOpen] = useState(false);
  const [drawings, setDrawings] = useState<Drawing[]>([]);
  const [tool, setTool] = useState<'h' | 't' | 'p' | null>(null);
  const [pending, setPending] = useState<{ time: number; price: number } | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const toolRef = useRef(tool);
  const pendingRef = useRef(pending);
  const drawingsRef = useRef(drawings);
  const candleTimesRef = useRef<number[]>([]);
  const dragRef = useRef<{ index: number; part: 'h' | 'a' | 'b' } | null>(null);
  toolRef.current = tool;
  pendingRef.current = pending;
  drawingsRef.current = drawings;
  candleTimesRef.current = candles.map((c) => Math.floor(c.time / 1000));

  useEffect(() => { setIndicators(readJson<IndicatorId[]>(IND_KEY, [])); }, []);
  useEffect(() => {
    if (!toolsOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setToolsOpen(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [toolsOpen]);
  // Synced from another device: reload what changed.
  useEffect(() => {
    const onApplied = (e: Event) => {
      const key = (e as CustomEvent<{ key: string }>).detail?.key;
      if (key === 'indicators') setIndicators(readJson<IndicatorId[]>(IND_KEY, []));
      if (key === 'drawings') { setDrawings(readJson<Drawing[]>(drawKey(symbol), [])); setSelected(null); }
    };
    window.addEventListener('px:prefs-applied', onApplied);
    return () => window.removeEventListener('px:prefs-applied', onApplied);
  }, [symbol]);
  useEffect(() => { setDrawings(readJson<Drawing[]>(drawKey(symbol), [])); setTool(null); setPending(null); setSelected(null); }, [symbol]);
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
      width: Math.max(1, el.clientWidth),
      height: Math.max(1, el.clientHeight),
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
      if (mode === 'p') {
        // Hand the clicked price to the order ticket as a limit price.
        window.dispatchEvent(new CustomEvent('perpsx:chart-price', { detail: { symbol, price } }));
        setTool(null);
        return;
      }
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
    // Select / drag existing drawings when no tool is active.
    const local = (e: MouseEvent) => { const r = el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const hit = (x: number, y: number): { index: number; part: 'h' | 'a' | 'b' | 'line' } | null => {
      const times = candleTimesRef.current;
      const list = drawingsRef.current;
      for (let i = list.length - 1; i >= 0; i--) {
        const d = list[i];
        if (d.kind === 'h') {
          const py = series.priceToCoordinate(d.price);
          if (py != null && Math.abs(py - y) <= 6) return { index: i, part: 'h' };
          continue;
        }
        const pts = [d.a, d.b].map((p) => {
          const t = snapTime(times, p.time);
          return { x: t == null ? null : chart.timeScale().timeToCoordinate(t as UTCTimestamp), y: series.priceToCoordinate(p.price) };
        });
        if (pts.some((p) => p.x == null || p.y == null)) continue;
        const [a, b] = pts as { x: number; y: number }[];
        if (Math.hypot(a.x - x, a.y - y) <= 8) return { index: i, part: 'a' };
        if (Math.hypot(b.x - x, b.y - y) <= 8) return { index: i, part: 'b' };
        const len2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
        const t = len2 ? Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / len2)) : 0;
        if (Math.hypot(a.x + t * (b.x - a.x) - x, a.y + t * (b.y - a.y) - y) <= 6) return { index: i, part: 'line' };
      }
      return null;
    };
    const onDown = (e: MouseEvent) => {
      if (toolRef.current || e.button !== 0) return;
      const { x, y } = local(e);
      const h = hit(x, y);
      setSelected(h ? h.index : null);
      if (!h || h.part === 'line') return;
      dragRef.current = { index: h.index, part: h.part };
      chart.applyOptions({ handleScroll: false, handleScale: false });
      e.stopPropagation();
    };
    const onMove = (e: MouseEvent) => {
      const { x, y } = local(e);
      const drag = dragRef.current;
      if (!drag) {
        if (toolRef.current) return;
        const h = hit(x, y);
        el.style.cursor = !h ? '' : h.part === 'h' ? 'ns-resize' : h.part === 'line' ? 'pointer' : 'move';
        return;
      }
      const raw = series.coordinateToPrice(y);
      if (raw == null) return;
      const price = Number(raw.toPrecision(6));
      setDrawings((cur) => cur.map((d, i) => {
        if (i !== drag.index) return d;
        if (d.kind === 'h') return { ...d, price };
        const time = chart.timeScale().coordinateToTime(x) as number | null;
        const end = { time: time ?? d[drag.part as 'a' | 'b'].time, price };
        return drag.part === 'a' ? { ...d, a: end } : { ...d, b: end };
      }));
    };
    const onUp = () => {
      if (!dragRef.current) return;
      dragRef.current = null;
      chart.applyOptions({ handleScroll: true, handleScale: true });
      setDrawings((cur) => {
        // Keep trendline points ordered by time after a drag.
        const next = cur.map((d) => (d.kind === 't' && d.a.time > d.b.time ? { ...d, a: d.b, b: d.a } : d));
        writeJson(drawKey(symbol), next);
        return next;
      });
    };
    el.addEventListener('mousedown', onDown, true);
    el.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    el.addEventListener('click', onClick);

    const ro = new ResizeObserver(() => {
      if (!chartRef.current || !el) return;
      const width = el.clientWidth;
      const height = el.clientHeight;
      // Hidden/collapsed parents can report zero while tabs or responsive
      // layouts settle. Keep the last valid chart size until it is measurable.
      if (width <= 0 || height <= 0) return;
      chartRef.current.applyOptions({ width, height });
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      el.removeEventListener('click', onClick);
      el.removeEventListener('mousedown', onDown, true);
      el.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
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
    const layout = layoutFor(indicators);
    const line = (color: string, dashed = false) => chart.addLineSeries({ color, lineWidth: 1, lineStyle: dashed ? LineStyle.Dashed : LineStyle.Solid, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
    indSeriesRef.current = indicators.map((id) => {
      const color = INDICATORS.find((i) => i.id === id)!.color;
      if (id === 'bb') return { id, series: [line(color, true), line(color), line(color, true)] };
      if (id === 'vol') {
        const h = chart.addHistogramSeries({ priceFormat: { type: 'volume' }, priceScaleId: 'vol', priceLineVisible: false, lastValueVisible: false });
        h.priceScale().applyOptions({ scaleMargins: layout.margins.vol });
        return { id, series: [h] };
      }
      if (id === 'rsi') {
        const r = chart.addLineSeries({ color, lineWidth: 1, priceScaleId: 'rsi', priceLineVisible: false, lastValueVisible: true, crosshairMarkerVisible: false, autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }) });
        r.priceScale().applyOptions({ scaleMargins: layout.margins.rsi });
        for (const level of [30, 70]) r.createPriceLine({ price: level, color: '#444', lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: false, title: '' });
        return { id, series: [r] };
      }
      if (id === 'macd') {
        const hist = chart.addHistogramSeries({ priceScaleId: 'macd', priceLineVisible: false, lastValueVisible: false });
        const m = chart.addLineSeries({ color, lineWidth: 1, priceScaleId: 'macd', priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
        const sig = chart.addLineSeries({ color: '#ffb74d', lineWidth: 1, priceScaleId: 'macd', priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
        hist.priceScale().applyOptions({ scaleMargins: layout.margins.macd });
        return { id, series: [hist, m, sig] };
      }
      return { id, series: [line(color)] };
    });
    chart.priceScale('right').applyOptions({ scaleMargins: { top: 0.08, bottom: layout.candleBottom } });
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
      if (g.id === 'rsi') g.series[0].setData(toLine(rsi(bars, 14)));
      if (g.id === 'macd') {
        const m = macd(bars);
        g.series[0].setData(m.histogram.map((p) => ({ time: p.time as UTCTimestamp, value: p.value, color: p.value >= 0 ? 'rgba(0,230,118,0.4)' : 'rgba(255,82,82,0.4)' })));
        g.series[1].setData(toLine(m.macd));
        g.series[2].setData(toLine(m.signal));
      }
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
    const style = (i: number) => (i === selected ? { color: '#ffffff', lineWidth: 2 as const } : { color: '#bdbdbd', lineWidth: 1 as const });
    const lines = drawings.flatMap((d, i) => (d.kind === 'h' ? [series.createPriceLine({
      price: d.price, ...style(i), lineStyle: LineStyle.Solid, axisLabelVisible: true, title: '',
    })] : []));
    const trends: ISeriesApi<'Line'>[] = [];
    for (const [i, d] of drawings.entries()) {
      if (d.kind !== 't') continue;
      const ta = snapTime(times, d.a.time);
      const tb = snapTime(times, d.b.time);
      if (ta == null || tb == null || ta === tb) continue;
      const s = chart.addLineSeries({ ...style(i), priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, pointMarkersVisible: i === selected });
      s.setData([{ time: ta as UTCTimestamp, value: d.a.price }, { time: tb as UTCTimestamp, value: d.b.price }]);
      trends.push(s);
    }
    return () => {
      for (const pl of lines) { try { series.removePriceLine(pl); } catch { /* removed */ } }
      for (const s of trends) { try { chart.removeSeries(s); } catch { /* removed */ } }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawings, barTimesKey, hasData, symbol, selected]);

  const deleteSelected = useCallback(() => {
    if (selected == null) return;
    saveDrawings(drawings.filter((_, i) => i !== selected));
    setSelected(null);
  }, [selected, drawings, saveDrawings]);
  useEffect(() => {
    if (selected == null) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSelected(); }
      if (e.key === 'Escape') setSelected(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected, deleteSelected]);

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
  const showLoader = dataStatus === 'loading' && candles.length === 0;

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="terminal-panel-header shrink-0">
        {dragHandle}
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
        {onToggleFullscreen && (
          <button
            type="button"
            onClick={onToggleFullscreen}
            aria-label={isFullscreen ? 'Exit chart fullscreen' : 'View chart fullscreen'}
            title={isFullscreen ? 'Exit fullscreen (Esc)' : 'Fullscreen chart'}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-3 text-text-muted transition-colors hover:text-white focus-ring"
          >
            {isFullscreen ? <Minimize2 aria-hidden="true" size={15} /> : <Maximize2 aria-hidden="true" size={15} />}
          </button>
        )}
      </div>
      <div className={clsx('relative flex-1 min-h-0', tool && 'cursor-crosshair')}>
        <div className="pointer-events-none absolute inset-y-2 left-2 right-2 z-20">
          <button
            type="button"
            aria-label={toolsOpen ? 'Close chart tools' : 'Open chart tools'}
            aria-expanded={toolsOpen}
            aria-controls="price-chart-tools"
            title={toolsOpen ? 'Close chart tools' : 'Indicators and drawing tools'}
            onClick={() => setToolsOpen((open) => !open)}
            className={clsx(
              'pointer-events-auto relative flex h-9 w-9 items-center justify-center rounded-lg border border-border shadow-lg transition-colors focus-ring',
              toolsOpen ? 'bg-white text-black' : 'bg-[#101112]/95 text-text-muted hover:text-white',
            )}
          >
            <SlidersHorizontal aria-hidden="true" size={16} />
            {indicators.length + (drawings.length > 0 ? 1 : 0) > 0 && (
              <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand px-1 text-[9px] font-semibold text-black">
                {indicators.length + (drawings.length > 0 ? 1 : 0)}
              </span>
            )}
          </button>
          <section
              id="price-chart-tools"
              aria-label="Chart indicators and drawing tools"
              hidden={!toolsOpen}
              style={{ width: 'min(13rem, calc(100% - 3.25rem))' }}
              className={clsx('pointer-events-auto absolute bottom-0 left-11 top-0 flex-col overflow-hidden rounded-xl border border-border bg-[#101112]/[0.98] shadow-2xl backdrop-blur-md', toolsOpen ? 'flex' : 'hidden')}
            >
              <header className="flex shrink-0 items-center justify-between border-b border-border px-3 py-2">
                <span className="text-xs font-semibold text-white">Chart tools</span>
                <button type="button" aria-label="Close chart tools" onClick={() => setToolsOpen(false)} className="rounded-md p-1 text-text-dim hover:bg-white/[0.08] hover:text-white focus-ring">
                  <X aria-hidden="true" size={14} />
                </button>
              </header>
              <div className="min-h-0 flex-1 overflow-y-auto p-2">
                <p className="mb-1 px-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-text-dim">Indicators</p>
                <div role="group" aria-label="Indicators" className="space-y-0.5">
                  {INDICATORS.map((ind) => {
                    const on = indicators.includes(ind.id);
                    return (
                      <button key={ind.id} type="button" aria-pressed={on} onClick={() => toggleIndicator(ind.id)}
                        className={clsx('flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs font-medium transition-colors focus-ring', on ? 'bg-white/[0.09] text-white' : 'text-text-muted hover:bg-white/[0.05] hover:text-white')}>
                        <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: on ? ind.color : 'currentColor', opacity: on ? 1 : 0.45 }} />
                        {ind.label}
                        {on && <span className="ml-auto text-[10px] text-text-dim">On</span>}
                      </button>
                    );
                  })}
                </div>
                <div className="my-2 border-t border-border" />
                <p className="mb-1 px-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-text-dim">Drawing</p>
                <div role="group" aria-label="Drawing tools" className="space-y-0.5">
                  {([['p', 'Limit price', Crosshair], ['h', 'Horizontal line', Minus], ['t', 'Trendline', TrendingUp]] as const).map(([id, label, Icon]) => (
                    <button key={id} type="button" aria-pressed={tool === id} onClick={() => { setTool(tool === id ? null : id); setPending(null); }}
                      className={clsx('flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors focus-ring', tool === id ? 'bg-white text-black' : 'text-text-muted hover:bg-white/[0.05] hover:text-white')}>
                      <Icon aria-hidden="true" size={14} />{label}
                    </button>
                  ))}
                </div>
                {(selected != null || drawings.length > 0) && (
                  <div className="mt-2 space-y-1 border-t border-border pt-2">
                    {selected != null && (
                      <button type="button" onClick={deleteSelected} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-text-muted hover:bg-white/[0.05] hover:text-white focus-ring">
                        <Trash2 aria-hidden="true" size={14} />Delete selected line
                      </button>
                    )}
                    {drawings.length > 0 && (
                      <button type="button" aria-label={`Clear ${drawings.length} drawings`} onClick={() => { saveDrawings([]); setSelected(null); }} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-text-muted hover:bg-white/[0.05] hover:text-white focus-ring">
                        <Trash2 aria-hidden="true" size={14} />Clear drawings <span className="ml-auto">{drawings.length}</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
              {(tool || (!tool && selected != null)) && (
                <p className="shrink-0 border-t border-border px-3 py-2 text-[10px] leading-relaxed text-text-muted" role="status">
                  {tool === 'p' ? 'Click a price to use it as your limit price' : tool === 'h' ? 'Click a price to place the line' : tool === 't' ? pending ? 'Click the second point' : 'Click the first point' : 'Drag a line or press Delete'}
                </p>
              )}
          </section>
        </div>
        {showLoader && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-surface">
            <div className="flex flex-col items-center gap-2 text-center">
              <Spinner size="md" />
              <span className="text-xs text-text-muted">Loading market candles…</span>
            </div>
          </div>
        )}
        {dataStatus === 'empty' && candles.length === 0 && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-surface px-4 text-center text-xs text-text-muted" role="status">
            No candle history is available for this market and timeframe.
          </div>
        )}
        {dataStatus === 'error' && candles.length === 0 && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-surface px-4 text-center" role="alert">
            <p className="text-sm font-medium text-white">Chart data is temporarily unavailable</p>
            <p className="max-w-sm text-xs text-text-muted">
              {dataError === 'rate-limited' ? 'Market data is rate limited. Try again shortly.' : 'The market data request failed. Your trading account and open orders are unaffected.'}
            </p>
            {onRetry && <button type="button" onClick={onRetry} className="mt-1 rounded-md border border-border px-3 py-1.5 text-xs text-white hover:bg-white/[0.06] focus-ring">Retry chart data</button>}
          </div>
        )}
        {dataStatus === 'error' && candles.length > 0 && (
          <div className="absolute right-2 top-2 z-10 flex items-center gap-2 rounded-md border border-amber-300/20 bg-black/80 px-2 py-1 text-[10px] text-amber-100" role="status">
            Showing last candles · refresh failed
            {onRetry && <button type="button" onClick={onRetry} className="underline underline-offset-2 focus-ring">Retry</button>}
          </div>
        )}
        <div ref={containerRef} className="absolute inset-0" />
      </div>
    </div>
  );
}
