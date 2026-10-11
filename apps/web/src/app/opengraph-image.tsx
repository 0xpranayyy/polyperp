import { ImageResponse } from 'next/og';
import type { Market } from '@polyperp/shared';
import { fmtPrice } from '@/lib/format-market';
import { C, ChangePill, loadOgAssets, OG_SIZE, OgFrame, Sparkline, tickerOf, weekOfCloses } from '@/lib/server/og';
import { getPublicMarkets } from '@/lib/server/public-markets';

export const revalidate = 3600;
export const size = OG_SIZE;
export const contentType = 'image/png';
export const alt = 'PerpsX: perpetual futures trading on Polymarket Perps';

/** The two busiest crypto markets and the busiest market from any other class. */
function featured(markets: Market[]): Market[] {
  const byVolume = [...markets].sort((a, b) => b.volume24h - a.volume24h);
  const crypto = byVolume.filter((m) => m.assetClass === 'crypto').slice(0, 2);
  const other = byVolume.find((m) => m.assetClass !== 'crypto');
  return [...crypto, ...(other ? [other] : [])];
}

function MarketCard({ m, closes, index }: { m: Market; closes: number[]; index: number }) {
  const up = closes.length > 1 ? closes[closes.length - 1] >= closes[0] : m.change24h >= 0;
  const lead = index === 0;
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: 440, padding: '18px 22px', borderRadius: 22, border: `1px solid ${lead ? 'rgba(201,255,51,0.30)' : C.line}`, background: lead ? 'rgba(201,255,51,0.055)' : 'rgba(255,255,255,0.04)', marginLeft: index === 1 ? 36 : 0, boxShadow: '0 24px 60px rgba(0,0,0,0.6)' }}>
      <div style={{ display: 'flex', flexDirection: 'column', width: 200 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ display: 'flex', fontSize: 24, fontWeight: 700, letterSpacing: -0.5 }}>{tickerOf(m)}</div>
          {m.openPrice24h != null && <ChangePill change={m.change24h} size={15} />}
        </div>
        <div style={{ display: 'flex', marginTop: 6, fontSize: 22, fontWeight: 500, color: C.muted, letterSpacing: -0.3 }}>${fmtPrice(m.markPrice, m.priceDecimals ?? 2)}</div>
      </div>
      <Sparkline values={closes} width={170} height={60} color={up ? C.up : C.down} id={`card${index}`} strokeWidth={2.5} />
    </div>
  );
}

export default async function Image() {
  const [{ fonts, mark }, markets] = await Promise.all([loadOgAssets(), getPublicMarkets().catch(() => [] as Market[])]);
  const cards = featured(markets);
  const closes = await Promise.all(cards.map((m) => weekOfCloses(m)));

  return new ImageResponse(
    (
      <OgFrame mark={mark} footerLeft={markets.length ? `${markets.length} markets · pro charts, order book and risk tools` : 'Pro charts, order book and risk tools'}>
        <div style={{ display: 'flex', width: '100%', alignItems: 'center', justifyContent: 'space-between', paddingTop: 8 }}>
          <div style={{ display: 'flex', flexDirection: 'column', width: 560 }}>
            <div style={{ display: 'flex', alignSelf: 'flex-start', fontSize: 16, fontWeight: 600, letterSpacing: 2.4, color: C.brand, padding: '8px 16px', borderRadius: 999, background: 'rgba(201,255,51,0.08)', border: '1px solid rgba(201,255,51,0.22)' }}>
              PERPETUAL FUTURES TERMINAL
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', marginTop: 24, fontSize: 62, fontWeight: 800, letterSpacing: -2.8, lineHeight: 1.04 }}>
              <span>Trade perpetual</span>
              <span>futures from</span>
              <span style={{ backgroundImage: `linear-gradient(90deg, ${C.brand}, #eaffb0)`, backgroundClip: 'text', color: 'transparent' }}>your own wallet.</span>
            </div>
            <div style={{ display: 'flex', marginTop: 22, fontSize: 22, fontWeight: 500, color: C.muted, lineHeight: 1.45 }}>
              Crypto, stocks, indices and commodities on Polymarket Perps. Settled in pUSD.
            </div>
          </div>
          {cards.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {cards.map((m, i) => <MarketCard key={m.id} m={m} closes={closes[i]} index={i} />)}
            </div>
          )}
        </div>
      </OgFrame>
    ),
    { ...size, fonts },
  );
}
