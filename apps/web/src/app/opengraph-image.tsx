import { ImageResponse } from 'next/og';
import { getPublicMarkets } from '@/lib/server/public-markets';

export const revalidate = 3600;
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';
export const alt = 'PerpsX: perpetual futures trading on Polymarket Perps';

const CLASSES = ['Crypto', 'Stocks', 'Indices', 'Commodities'];

export default async function Image() {
  const count = (await getPublicMarkets().catch(() => [])).length;
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: 72, background: 'radial-gradient(circle at 85% 15%, rgba(201,255,51,0.16), transparent 45%), linear-gradient(135deg, #0b0b0b, #050505)', color: '#fff', fontFamily: 'sans-serif' }}>
        <div style={{ display: 'flex', fontSize: 40, fontWeight: 700 }}>
          <span>Perps</span><span style={{ color: '#c9ff33' }}>X</span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <div style={{ fontSize: 92, fontWeight: 800, letterSpacing: -3, lineHeight: 1.02 }}>Perpetual futures,</div>
          <div style={{ fontSize: 92, fontWeight: 800, letterSpacing: -3, lineHeight: 1.02, color: 'rgba(255,255,255,0.55)' }}>from your own wallet.</div>
          <div style={{ display: 'flex', gap: 14, marginTop: 40 }}>
            {CLASSES.map((c) => (
              <div key={c} style={{ display: 'flex', fontSize: 26, padding: '10px 22px', borderRadius: 999, border: '1px solid rgba(255,255,255,0.18)', color: 'rgba(255,255,255,0.8)' }}>{c}</div>
            ))}
          </div>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 24, color: 'rgba(255,255,255,0.55)' }}>
          <span>{count ? `${count} markets · settled in pUSD` : 'Settled in pUSD'}</span>
          <span>on Polymarket Perps</span>
        </div>
      </div>
    ),
    size,
  );
}
