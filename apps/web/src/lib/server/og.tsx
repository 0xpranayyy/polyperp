import 'server-only';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ReactNode } from 'react';
import { createPublicClient, PerpsKlineInterval } from '@polymarket/client';
import type { Market } from '@polyperp/shared';
import { APP_URL } from '@/lib/brand';

/** Share images (Open Graph / X cards): shared fonts, colours, chrome and charts. */

export const OG_SIZE = { width: 1200, height: 630 };

export const C = {
  bg: '#050505',
  text: '#ffffff',
  muted: 'rgba(255,255,255,0.56)',
  dim: 'rgba(255,255,255,0.36)',
  line: 'rgba(255,255,255,0.09)',
  glass: 'rgba(255,255,255,0.035)',
  brand: '#C9FF33',
  up: '#00e676',
  down: '#ff5252',
};

const ASSETS = join(process.cwd(), 'assets/og');
let assets: Promise<{ fonts: { name: string; data: Buffer; weight: 500 | 600 | 700 | 800; style: 'normal' }[]; mark: string }> | null = null;

/** Inter (OFL) in the weights the cards use, and the app icon as a data URL. */
export function loadOgAssets() {
  assets ??= (async () => {
    const weights = [500, 600, 700, 800] as const;
    const fonts = await Promise.all(weights.map(async (weight) => ({
      name: 'Inter', data: await readFile(join(ASSETS, `inter-${weight}.woff`)), weight, style: 'normal' as const,
    })));
    const mark = `data:image/png;base64,${(await readFile(join(ASSETS, 'mark.png'))).toString('base64')}`;
    return { fonts, mark };
  })();
  assets.catch(() => { assets = null; });
  return assets;
}

/** Hourly closes for the last 7 days; empty when Polymarket is slow or down, so the card still renders. */
export async function weekOfCloses(market: Pick<Market, 'instrumentId'>): Promise<number[]> {
  if (market.instrumentId == null) return [];
  const load = async () => {
    const pages = createPublicClient().listPerpsCandles({
      instrumentId: market.instrumentId!,
      interval: PerpsKlineInterval.OneHour,
      start: Date.now() - 7 * 24 * 3_600_000,
    });
    const rows: { t: number; c: number }[] = [];
    for await (const page of pages) {
      rows.push(...page.items.map((k) => ({ t: Number(k.timestamp), c: parseFloat(String(k.close)) })));
      if (rows.length >= 168) break;
    }
    return rows.filter((r) => Number.isFinite(r.c)).sort((a, b) => a.t - b.t).map((r) => r.c);
  };
  try {
    return await Promise.race([load(), new Promise<number[]>((resolve) => setTimeout(() => resolve([]), 4000))]);
  } catch {
    return [];
  }
}

/** Area chart as inline SVG: a soft gradient fill under a crisp line, ending in a glowing dot. */
export function Sparkline({ values, width, height, color, id, strokeWidth = 3 }: {
  values: number[]; width: number; height: number; color: string; id: string; strokeWidth?: number;
}) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pad = strokeWidth * 3;
  const pts = values.map((v, i) => [
    pad + (i / (values.length - 1)) * (width - pad * 2),
    pad + (1 - (v - min) / span) * (height - pad * 2),
  ]);
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  const area = `${line} L${pts[pts.length - 1][0].toFixed(1)} ${height} L${pts[0][0].toFixed(1)} ${height} Z`;
  const [ex, ey] = pts[pts.length - 1];
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
      <defs>
        <linearGradient id={`${id}-fill`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.32" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
        <radialGradient id={`${id}-glow`}>
          <stop offset="0%" stopColor={color} stopOpacity="0.55" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </radialGradient>
      </defs>
      <path d={area} fill={`url(#${id}-fill)`} />
      <path d={line} fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={ex} cy={ey} r={strokeWidth * 6} fill={`url(#${id}-glow)`} />
      <circle cx={ex} cy={ey} r={strokeWidth * 1.6} fill={color} />
    </svg>
  );
}

/** Faint 48px grid, brightest near the top right where the brand glow sits. */
function Grid() {
  const lines: ReactNode[] = [];
  for (let x = 48; x < OG_SIZE.width; x += 48) lines.push(<line key={`x${x}`} x1={x} y1={0} x2={x} y2={OG_SIZE.height} />);
  for (let y = 48; y < OG_SIZE.height; y += 48) lines.push(<line key={`y${y}`} x1={0} y1={y} x2={OG_SIZE.width} y2={y} />);
  return (
    <svg width={OG_SIZE.width} height={OG_SIZE.height} style={{ position: 'absolute', top: 0, left: 0 }}>
      <defs>
        <radialGradient id="grid-fade" cx="0.82" cy="0.18" r="0.9">
          <stop offset="0%" stopColor="#fff" stopOpacity="0.07" />
          <stop offset="100%" stopColor="#fff" stopOpacity="0.012" />
        </radialGradient>
      </defs>
      <g stroke="url(#grid-fade)" strokeWidth="1">{lines}</g>
    </svg>
  );
}

/** Background, brand bar and footer shared by every card. */
export function OgFrame({ mark, footerLeft, children }: { mark: string; footerLeft: ReactNode; children: ReactNode }) {
  const host = new URL(APP_URL).host.replace(/^www\./, '');
  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', position: 'relative', background: C.bg, color: C.text, fontFamily: 'Inter' }}>
      <div style={{ position: 'absolute', top: -260, right: -180, width: 820, height: 820, display: 'flex', background: 'radial-gradient(circle, rgba(201,255,51,0.20) 0%, rgba(201,255,51,0.05) 38%, rgba(201,255,51,0) 68%)' }} />
      <div style={{ position: 'absolute', bottom: -320, left: -240, width: 760, height: 760, display: 'flex', background: 'radial-gradient(circle, rgba(255,255,255,0.05) 0%, rgba(255,255,255,0) 65%)' }} />
      <Grid />
      <div style={{ position: 'absolute', top: 22, left: 22, right: 22, bottom: 22, display: 'flex', borderRadius: 30, border: `1px solid ${C.line}` }} />
      <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', width: '100%', height: '100%', padding: '58px 68px 54px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            {/* The icon is cropped so the mark fills its tile instead of floating in padding. */}
            <div style={{ display: 'flex', width: 52, height: 52, borderRadius: 14, overflow: 'hidden', background: '#111214', border: `1px solid ${C.line}`, alignItems: 'center', justifyContent: 'center' }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={mark} width={92} height={92} style={{ marginLeft: -2, marginTop: 2 }} alt="" />
            </div>
            <div style={{ display: 'flex', fontSize: 34, fontWeight: 700, letterSpacing: -1.2 }}>
              <span>Perps</span><span style={{ color: C.brand }}>X</span>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 20, fontWeight: 500, color: C.muted, padding: '10px 18px', borderRadius: 999, border: `1px solid ${C.line}`, background: C.glass }}>
            <div style={{ width: 8, height: 8, borderRadius: 8, background: C.brand, boxShadow: `0 0 12px ${C.brand}` }} />
            {host}
          </div>
        </div>
        <div style={{ display: 'flex', flex: 1 }}>{children}</div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 20, fontWeight: 500, color: C.dim }}>
          <div style={{ display: 'flex' }}>{footerLeft}</div>
          <div style={{ display: 'flex' }}>Trade on Polymarket Perps</div>
        </div>
      </div>
    </div>
  );
}

/** Percentage change across a series, for labelling a chart's colour. */
export const seriesChange = (v: number[]) => (v.length > 1 && v[0] ? ((v[v.length - 1] - v[0]) / v[0]) * 100 : null);

export const tickerOf = (m: Market) => (m.displaySymbol ?? m.symbol).replace(/-USD$/, '');

export function ChangePill({ change, size = 26 }: { change: number; size?: number }) {
  const up = change >= 0;
  const color = up ? C.up : C.down;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: size, fontWeight: 600, color, padding: `${size * 0.28}px ${size * 0.6}px`, borderRadius: 999, background: up ? 'rgba(0,230,118,0.12)' : 'rgba(255,82,82,0.12)', border: `1px solid ${up ? 'rgba(0,230,118,0.28)' : 'rgba(255,82,82,0.28)'}` }}>
      {/* Drawn, not typed: the Inter subset has no triangle glyphs. */}
      <svg width={size * 0.5} height={size * 0.42} viewBox="0 0 12 10">
        <path d={up ? 'M6 0 L12 10 L0 10 Z' : 'M0 0 L12 0 L6 10 Z'} fill={color} />
      </svg>
      {`${up ? '+' : ''}${change.toFixed(2)}%`}
    </div>
  );
}
