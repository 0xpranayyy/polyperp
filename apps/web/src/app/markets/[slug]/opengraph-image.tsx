import { ImageResponse } from 'next/og';
import { fmtFundingRate, fmtPrice, fmtUsd, openInterestNotional } from '@/lib/format-market';
import { findMarketBySlug } from '@/lib/market-slug';
import { C, ChangePill, loadOgAssets, OG_SIZE, OgFrame, seriesChange, Sparkline, tickerOf, weekOfCloses } from '@/lib/server/og';
import { getPublicMarkets } from '@/lib/server/public-markets';

export const revalidate = 300;
export const size = OG_SIZE;
export const contentType = 'image/png';
export const alt = 'PerpsX market';

const CLASS = { crypto: 'Crypto', equity: 'Stock', index: 'Index', commodity: 'Commodity', other: 'Other' } as const;

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, padding: '0 26px' }}>
      <div style={{ display: 'flex', fontSize: 17, fontWeight: 500, color: C.dim, letterSpacing: 0.4 }}>{label}</div>
      <div style={{ display: 'flex', marginTop: 6, fontSize: 30, fontWeight: 600, letterSpacing: -0.6, color: tone ?? C.text }}>{value}</div>
    </div>
  );
}

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [{ fonts, mark }, markets] = await Promise.all([loadOgAssets(), getPublicMarkets().catch(() => [])]);
  const m = findMarketBySlug(markets, slug);
  const closes = m ? await weekOfCloses(m) : [];
  const sym = m ? tickerOf(m) : slug.toUpperCase();
  const weekUp = closes.length > 1 ? closes[closes.length - 1] >= closes[0] : (m?.change24h ?? 0) >= 0;
  const chartColor = weekUp ? C.up : C.down;
  const interval = m?.fundingIntervalHours ?? 1;
  const week = seriesChange(closes);

  return new ImageResponse(
    (
      <OgFrame mark={mark} footerLeft={m?.isolatedOnly ? 'Isolated margin · settled in pUSD · live data' : 'Isolated or cross margin · settled in pUSD · live data'}>
        <div style={{ display: 'flex', flexDirection: 'column', width: '100%', justifyContent: 'center', paddingTop: 12 }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', flexDirection: 'column', marginTop: 8 }}>
              <div style={{ display: 'flex', alignSelf: 'flex-start', fontSize: 18, fontWeight: 600, letterSpacing: 2.4, color: C.brand, padding: '8px 16px', borderRadius: 999, background: 'rgba(201,255,51,0.08)', border: '1px solid rgba(201,255,51,0.22)' }}>
                {m ? `${CLASS[m.assetClass].toUpperCase()} PERPETUAL` : 'PERPETUAL FUTURES'}
              </div>
              <div style={{ display: 'flex', fontSize: sym.length > 6 ? 96 : 120, fontWeight: 800, letterSpacing: -5, lineHeight: 1, marginTop: 20 }}>{sym}</div>
              {m && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 22, marginTop: 18 }}>
                  <div style={{ display: 'flex', fontSize: 54, fontWeight: 600, letterSpacing: -2 }}>${fmtPrice(m.markPrice, m.priceDecimals ?? 2)}</div>
                  {m.openPrice24h != null && <ChangePill change={m.change24h} />}
                </div>
              )}
            </div>
            {closes.length > 1 && (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', marginTop: 4 }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, fontSize: 16, fontWeight: 600, letterSpacing: 2, color: C.dim, marginBottom: 4 }}>
                  7 DAYS
                  {week != null && <span style={{ fontSize: 20, letterSpacing: 0, color: chartColor }}>{`${week >= 0 ? '+' : ''}${week.toFixed(2)}%`}</span>}
                </div>
                <Sparkline values={closes} width={540} height={230} color={chartColor} id="week" strokeWidth={3.5} />
              </div>
            )}
          </div>
          {m && (
            <div style={{ display: 'flex', marginTop: 34, padding: '20px 0', borderRadius: 22, border: `1px solid ${C.line}`, background: C.glass }}>
              <Stat label="24H VOLUME" value={m.volume24h > 0 ? fmtUsd(m.volume24h) : '—'} />
              <div style={{ display: 'flex', width: 1, background: C.line }} />
              <Stat label="OPEN INTEREST" value={fmtUsd(openInterestNotional(m.openInterest, m.markPrice))} />
              <div style={{ display: 'flex', width: 1, background: C.line }} />
              <Stat label={`FUNDING (${interval}H)`} value={fmtFundingRate(m.fundingRate)} tone={m.fundingRate > 0 ? C.down : m.fundingRate < 0 ? C.up : undefined} />
              <div style={{ display: 'flex', width: 1, background: C.line }} />
              <Stat label="MAX LEVERAGE" value={`${m.maxLeverage}×`} tone={C.brand} />
            </div>
          )}
        </div>
      </OgFrame>
    ),
    { ...size, fonts },
  );
}
