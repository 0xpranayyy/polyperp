import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowRight, ChevronRight } from 'lucide-react';
import type { AssetClass, Market } from '@polyperp/shared';
import { APP_URL } from '@/lib/brand';
import { fmtFundingRate, fmtPrice, fmtUsd, openInterestNotional } from '@/lib/format-market';
import { findMarketBySlug, marketSlug } from '@/lib/market-slug';
import { annualizedFunding } from '@/lib/screener';
import { getPublicMarkets } from '@/lib/server/public-markets';

export const revalidate = 300;

const CLASS_NAME: Record<AssetClass, string> = { crypto: 'crypto', equity: 'stock', index: 'index', commodity: 'commodity', other: 'other' };

const ticker = (m: Market) => (m.displaySymbol ?? m.symbol).replace(/-USD$/, '');

async function load(slug: string): Promise<{ market: Market; related: Market[] } | null> {
  // A Polymarket outage throws (an error page, not a 404 that search engines
  // would treat as the page being gone); only an unknown market is "not found".
  const markets = await getPublicMarkets();
  const market = findMarketBySlug(markets, slug);
  if (!market) return null;
  const related = markets
    .filter((m) => m.assetClass === market.assetClass && m.id !== market.id)
    .sort((a, b) => b.volume24h - a.volume24h)
    .slice(0, 6);
  return { market, related };
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const data = await load(slug);
  if (!data) return { title: 'Market not found' };
  const m = data.market;
  const title = `${ticker(m)} Perpetual Futures: Price & Funding Rate`;
  const description = `Trade ${ticker(m)} perpetual futures on Polymarket Perps with up to ${m.maxLeverage}× leverage, settled in pUSD. Live price, funding rate, open interest and volume.`;
  return {
    title,
    description,
    alternates: { canonical: `${APP_URL}/markets/${marketSlug(m)}` },
    openGraph: { title: `${title} | PerpsX`, description, url: `${APP_URL}/markets/${marketSlug(m)}`, type: 'website' },
    twitter: { card: 'summary_large_image', title: `${title} | PerpsX`, description },
  };
}

function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <div className="min-w-0 px-4 py-4">
      <dt className="text-xs text-text-muted">{label}</dt>
      <dd className={`mt-1 truncate font-data text-lg font-semibold tabular-nums ${tone ?? ''}`}>{value}</dd>
      {sub && <dd className="mt-0.5 truncate text-[11px] text-text-dim">{sub}</dd>}
    </div>
  );
}

export default async function MarketPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const data = await load(slug);
  if (!data) notFound();
  const { market: m, related } = data;
  const dp = m.priceDecimals ?? 2;
  const sym = ticker(m);
  const changeKnown = m.openPrice24h != null;
  const interval = m.fundingIntervalHours ?? 1;
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: `${sym} perpetual futures`,
    url: `${APP_URL}/markets/${marketSlug(m)}`,
    breadcrumb: {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Markets', item: `${APP_URL}/markets` },
        { '@type': 'ListItem', position: 2, name: sym, item: `${APP_URL}/markets/${marketSlug(m)}` },
      ],
    },
  };

  return (
    <div className="mx-auto max-w-[1100px] px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-5 sm:pt-8 md:pb-12">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
      <nav aria-label="Breadcrumb" className="mb-5 flex items-center gap-1 text-xs text-text-muted">
        <Link href="/markets" className="hover:text-white">Markets</Link>
        <ChevronRight aria-hidden="true" size={12} />
        <span className="text-white">{sym}</span>
      </nav>

      <header className="flex flex-wrap items-end justify-between gap-6">
        <div className="min-w-0">
          <p className="text-sm text-text-muted">{CLASS_NAME[m.assetClass][0].toUpperCase() + CLASS_NAME[m.assetClass].slice(1)} perpetual · settled in pUSD</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-[-0.03em] sm:text-4xl">{sym} perpetual futures</h1>
          <p className="mt-3 flex items-baseline gap-3">
            <span className="font-data text-3xl font-semibold tabular-nums">${fmtPrice(m.markPrice, dp)}</span>
            {changeKnown && (
              <span className={`font-data text-sm tabular-nums ${m.change24h >= 0 ? 'text-green' : 'text-red'}`}>
                {m.change24h >= 0 ? '+' : ''}{m.change24h.toFixed(2)}% 24h
              </span>
            )}
          </p>
        </div>
        <Link href={`/trade/${m.id}`}
          className="inline-flex h-12 items-center gap-2 rounded-[var(--radius-control)] bg-brand px-6 text-sm font-semibold text-black transition-[filter] hover:brightness-105 focus-ring">
          Trade {sym}<ArrowRight aria-hidden="true" size={16} />
        </Link>
      </header>

      <dl className="surface-card mt-8 grid grid-cols-2 divide-border rounded-[var(--radius-panel)] border border-border sm:grid-cols-4 sm:divide-x [&>div:nth-child(-n+2)]:border-b sm:[&>div]:border-b-0">
        <Stat label="24h volume" value={fmtUsd(m.volume24h)} />
        <Stat label="Open interest" value={fmtUsd(openInterestNotional(m.openInterest, m.markPrice))} />
        <Stat label={`Funding (${interval}h)`} value={fmtFundingRate(m.fundingRate)}
          sub={`${(annualizedFunding(m.fundingRate, interval) * 100).toFixed(2)}% annualized`}
          tone={m.fundingRate > 0 ? 'text-red' : m.fundingRate < 0 ? 'text-green' : ''} />
        <Stat label="Max leverage" value={`${m.maxLeverage}×`} sub={m.isolatedOnly ? 'Isolated margin only' : 'Isolated or cross margin'} />
      </dl>
      <p className="mt-2 text-[11px] text-text-dim">Live data from Polymarket Perps, refreshed every few minutes on this page. The Terminal streams it in real time.</p>

      <div className="mt-10 grid gap-8 md:grid-cols-[1.4fr_1fr]">
        <section aria-labelledby="about-heading">
          <h2 id="about-heading" className="text-lg font-semibold">About {sym} perpetuals</h2>
          <div className="mt-3 space-y-3 text-sm leading-relaxed text-white/75">
            <p>
              A perpetual future lets you go long or short on {sym} without an expiry date. Your position is margined and settled in pUSD on Polymarket Perps, and you can use up to {m.maxLeverage}× leverage.
            </p>
            <p>
              Funding keeps the perpetual close to the oracle price. Every {interval === 1 ? 'hour' : `${interval} hours`}, longs pay shorts when the rate is positive and shorts pay longs when it is negative.
            </p>
            <p>
              PerpsX is an interface to Polymarket Perps: you trade from your own wallet, and orders are matched and settled by Polymarket. PerpsX never holds your funds.
            </p>
          </div>

          <h2 className="mt-8 text-lg font-semibold">Contract details</h2>
          <dl className="mt-3 divide-y divide-border rounded-[var(--radius-control)] border border-border text-sm">
            {[
              ['Symbol', m.symbol],
              ['Settlement', 'pUSD'],
              ['Funding interval', `${interval} hour${interval === 1 ? '' : 's'}`],
              ['Price tick', String(Number(m.tickSize.toFixed(dp)))],
              ['Maintenance margin', `${(m.maintenanceMarginPct * 100).toFixed(2)}%`],
              ...(m.minNotional ? [['Minimum order', `$${m.minNotional} notional`]] : []),
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4 px-4 py-2.5">
                <dt className="text-text-muted">{k}</dt><dd className="font-data tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
        </section>

        <aside aria-labelledby="related-heading">
          <h2 id="related-heading" className="text-lg font-semibold">More {CLASS_NAME[m.assetClass]} markets</h2>
          <ul className="mt-3 divide-y divide-border rounded-[var(--radius-control)] border border-border">
            {related.map((r) => (
              <li key={r.id}>
                <Link href={`/markets/${marketSlug(r)}`} className="flex items-center justify-between gap-3 px-4 py-3 text-sm transition-colors hover:bg-white/[0.03]">
                  <span className="min-w-0 truncate font-medium">{ticker(r)}</span>
                  <span className="flex items-baseline gap-3 font-data tabular-nums">
                    <span className="text-text-muted">${fmtPrice(r.markPrice, r.priceDecimals ?? 2)}</span>
                    {r.openPrice24h != null && <span className={`w-14 text-right text-xs ${r.change24h >= 0 ? 'text-green' : 'text-red'}`}>{r.change24h >= 0 ? '+' : ''}{r.change24h.toFixed(2)}%</span>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <Link href="/markets" className="mt-3 inline-flex items-center gap-1 text-sm text-text-muted hover:text-white">
            All markets<ChevronRight aria-hidden="true" size={14} />
          </Link>
        </aside>
      </div>

      <p className="mt-12 text-xs leading-relaxed text-text-dim">
        Perpetual futures are leveraged: losses build quickly and positions can be liquidated. Availability depends on your jurisdiction. Nothing on this page is investment advice.
      </p>
    </div>
  );
}
