import { ImageResponse } from 'next/og';
import { fmtPrice } from '@/lib/format-market';
import { findMarketBySlug } from '@/lib/market-slug';
import { getPublicMarkets } from '@/lib/server/public-markets';

export const revalidate = 300;
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';
export const alt = 'PerpsX market';

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const m = findMarketBySlug(await getPublicMarkets().catch(() => []), slug);
  const sym = m ? (m.displaySymbol ?? m.symbol).replace(/-USD$/, '') : slug.toUpperCase();
  const up = (m?.change24h ?? 0) >= 0;
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: 72, background: 'linear-gradient(135deg, #0b0b0b, #050505)', color: '#fff', fontFamily: 'sans-serif' }}>
        <div style={{ display: 'flex', fontSize: 36, fontWeight: 700 }}>
          <span>Perps</span><span style={{ color: '#c9ff33' }}>X</span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <div style={{ fontSize: 30, color: 'rgba(255,255,255,0.6)' }}>{m ? `${m.assetClass === 'equity' ? 'Stock' : m.assetClass[0].toUpperCase() + m.assetClass.slice(1)} perpetual futures` : 'Perpetual futures'}</div>
          <div style={{ fontSize: 120, fontWeight: 800, letterSpacing: -4 }}>{sym}</div>
          {m && (
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 28, fontSize: 52, fontWeight: 600 }}>
              <span>${fmtPrice(m.markPrice, m.priceDecimals ?? 2)}</span>
              {m.openPrice24h != null && <span style={{ fontSize: 36, color: up ? '#00e676' : '#ff5252' }}>{up ? '+' : ''}{m.change24h.toFixed(2)}% 24h</span>}
            </div>
          )}
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 24, color: 'rgba(255,255,255,0.55)' }}>
          <span>{m ? `Up to ${m.maxLeverage}× leverage · settled in pUSD` : 'Trade on Polymarket Perps'}</span>
          <span>on Polymarket Perps</span>
        </div>
      </div>
    ),
    size,
  );
}
