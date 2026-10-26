'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import clsx from 'clsx';
import { PerpsPnlInterval } from '@polymarket/bindings/perps';
import { api } from '@/lib/api';
import { useAccountData } from '@/hooks/use-account-data';
import { AccountPageGate } from '@/components/account-page-gate';
import { PositionsTable } from '@/components/positions-table';
import { rangeToQuery, type EquityRange } from '@/components/equity-chart-options';
import { RealizedPnl } from '@/components/account/realized-pnl';
import { PortfolioRisk } from '@/components/account/portfolio-risk';
import { PortfolioHero } from '@/components/account/portfolio-hero';
import { PolymarketFeeTiers } from '@/components/account/polymarket-fee-tiers';
import { AccountActivityTabs } from '@/components/account/account-activity-tabs';
import { Card, PageHeader } from '@/components/ui';
import { Button } from '@/components/ui';
import { DEFAULT_TRADE_HREF } from '@/lib/config';
import { fmtPrice } from '@/lib/format-market';
import { timeAgo, usd } from '@/lib/format-account';
import { useStableMarkets } from '@/hooks/use-stable-markets';
import { ArrowUpRight, ChevronRight, Wallet } from 'lucide-react';
import { useBetaClientStatus } from '@/lib/beta-client';

const INTERVAL_MAP: Record<ReturnType<typeof rangeToQuery>['interval'], PerpsPnlInterval> = {
  '1h': PerpsPnlInterval.OneHour,
  '4h': PerpsPnlInterval.FourHours,
  '1d': PerpsPnlInterval.OneDay,
};

const EquityChart = dynamic(() => import('@/components/equity-chart').then((module) => module.EquityChart), {
  loading: () => <div className="h-full w-full animate-pulse rounded-lg bg-white/[0.02]" aria-label="Loading equity chart" />,
});

export default function PortfolioPage() {
  const betaStatus = useBetaClientStatus();
  const account = useAccountData(15_000);
  const { wallet, positions, fills } = account;
  const markets = useStableMarkets(5_000);
  const [stats, setStats] = useState<Awaited<ReturnType<typeof api.getPortfolioStats>> | null>(null);
  const [equityRange, setEquityRange] = useState<EquityRange>('7d');
  const [equityPoints, setEquityPoints] = useState<{ timestamp: number; equity: number }[]>([]);
  const [equityLoading, setEquityLoading] = useState(true);

  useEffect(() => {
    if (!account.token || !account.canTrade) return;
    api.getPortfolioStats(account.token)
      .then(setStats)
      .catch(() => setStats(null));
  }, [account.token, account.canTrade, fills.length, positions.length]);

  const loadEquity = useCallback(async (range: EquityRange) => {
    if (!account.token || !account.canTrade) return;
    setEquityLoading(true);
    try {
      const { days, interval } = rangeToQuery(range);
      const points = await api.getEquityHistory(account.token, INTERVAL_MAP[interval], days);
      setEquityPoints(points);
    } catch {
      setEquityPoints([]);
    } finally {
      setEquityLoading(false);
    }
  }, [account.token, account.canTrade]);

  useEffect(() => {
    void loadEquity(equityRange);
  }, [equityRange, loadEquity]);

  const handleRangeChange = (range: EquityRange) => {
    setEquityRange(range);
  };

  const totalPnl = positions.reduce((s, p) => s + p.unrealizedPnl, 0);
  const balance = wallet?.balancePusd ?? 0;
  const maintenance = wallet?.maintenanceMargin ?? 0;
  // Maintenance margin as a share of account value: liquidation risk rises toward 100%.
  const marginRatio = balance > 0 ? Math.min(1, maintenance / balance) : 0;
  const bySymbol = new Map(markets.map((m) => [m.id, m]));

  return (
    <AccountPageGate state={account} connectTitle="Connect to see your portfolio" connectDescription="Open positions, profit and loss, and account value from your Polymarket Perps account.">
      <div className="max-w-[1200px] mx-auto px-4 pt-5 sm:pt-8 pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-8 animate-fade-in">
        <PageHeader
          title="Portfolio"
          eyebrow="Account"
          description="Balance, exposure and performance at a glance."
          actions={<>
            {betaStatus !== 'recovery_only' && <Button asChild variant="secondary" size="sm"><Link href="/wallet"><Wallet aria-hidden="true" size={14} />Deposit</Link></Button>}
            {betaStatus !== 'recovery_only' && <Button asChild size="sm"><Link href={DEFAULT_TRADE_HREF}>The Terminal<ArrowUpRight aria-hidden="true" size={14} /></Link></Button>}
          </>}
        />

        <div className="mb-4">
          <PortfolioHero
            balance={wallet?.balancePusd ?? null}
            available={wallet?.availableBalance ?? null}
            marginUsed={wallet?.marginUsed ?? null}
            positionValue={wallet?.positionValue ?? null}
            unrealizedPnl={totalPnl}
            openPositions={positions.length}
            marginRatio={marginRatio}
            range={equityRange}
            onRangeChange={handleRangeChange}
            chart={<EquityChart bare points={equityPoints} loading={equityLoading} range={equityRange} onRangeChange={handleRangeChange} />}
          />
        </div>

        <PolymarketFeeTiers feeTier={wallet?.feeTier} />

        {stats && (
          <Card padding={false} className="mb-8">
            <dl className="grid grid-cols-2 sm:grid-cols-4 divide-white/[0.06] sm:divide-x">
              {[
                { label: 'Volume, 7d', value: stats.volume7d != null ? usd(stats.volume7d) : '—' },
                { label: 'Maker share, 7d', value: stats.makerShare7d != null ? `${(stats.makerShare7d * 100).toFixed(0)}%` : '—' },
                { label: 'Recent fills', value: stats.fillsCapped ? `${stats.totalTrades}+` : stats.totalTrades.toLocaleString() },
                { label: stats.fillsCapped ? `Fees, last ${stats.totalTrades} fills` : 'Fees paid', value: usd(stats.totalFees) },
              ].map(({ label, value }) => (
                <div key={label} className="px-4 py-3.5">
                  <dt className="text-xs text-text-muted">{label}</dt>
                  <dd className="mt-1 font-data text-sm font-medium tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
          </Card>
        )}


        {account.token && <RealizedPnl token={account.token} />}

        <PortfolioRisk positions={positions} markets={markets} />

        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-text-dim">Account activity</p>
            <h2 className="mt-0.5 text-base font-semibold">Positions &amp; history</h2>
          </div>
          <AccountActivityTabs active="positions" compact />
        </div>

        <section aria-labelledby="positions-heading" className="mb-8">
          <div className="mb-3 flex items-center justify-between">
            <h2 id="positions-heading" className="flex items-center gap-2 text-sm font-semibold">
              Positions
              <span className="font-data text-xs font-normal text-text-dim tabular-nums">{positions.length}</span>
            </h2>
          </div>
          <PositionsTable positions={positions} />
        </section>

        {fills.length > 0 && (
          <section aria-labelledby="fills-heading">
            <div className="mb-3 flex items-center justify-between">
              <h2 id="fills-heading" className="text-sm font-semibold">Recent fills</h2>
              <Link href="/history" className="inline-flex items-center gap-1 text-xs text-text-muted hover:text-white transition-colors">
                View all<ChevronRight aria-hidden="true" size={13} />
              </Link>
            </div>
            <Card padding={false}>
              <ul className="divide-y divide-border">
                {fills.slice(0, 10).map((f) => {
                  const m = bySymbol.get(f.marketId);
                  return (
                    <li key={f.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm transition-colors hover:bg-white/[0.02]">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className={clsx(
                          'w-10 shrink-0 text-xs font-medium',
                          f.side === 'buy' ? 'text-green' : 'text-red',
                        )}>{f.side === 'buy' ? 'Buy' : 'Sell'}</span>
                        <div className="min-w-0">
                          <p className="truncate font-medium">{m?.symbol ?? `Market ${f.marketId}`}</p>
                          <p className="font-data text-xs text-text-muted tabular-nums">
                            {f.size.toLocaleString(undefined, { maximumFractionDigits: m?.quantityDecimals ?? 4 })} @ ${fmtPrice(f.price, m?.priceDecimals ?? 2)}
                          </p>
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <span className="text-xs text-text-muted">{f.isMaker ? 'Maker' : 'Taker'}</span>
                        <p className="mt-1 text-micro text-text-dim" title={new Date(f.timestamp).toLocaleString()}>{timeAgo(f.timestamp)}</p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </Card>
          </section>
        )}
      </div>
    </AccountPageGate>
  );
}
