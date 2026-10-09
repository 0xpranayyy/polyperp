'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { PerpsPnlInterval } from '@polymarket/bindings/perps';
import { useStore } from '@/lib/store';
import { api } from '@/lib/api';
import { useAccountData } from '@/hooks/use-account-data';
import { AccountPageGate } from '@/components/account-page-gate';
import { PositionsTable } from '@/components/positions-table';
import { EquityChart, rangeToQuery, type EquityRange } from '@/components/equity-chart';
import { Card, PageHeader, Stat } from '@/components/ui';
import { Button } from '@/components/ui';
import { DEFAULT_TRADE_HREF } from '@/lib/config';
import { fmtPrice } from '@/lib/format-market';
import { signedUsd, timeAgo, usd } from '@/lib/format-account';
import { useStableMarkets } from '@/hooks/use-stable-markets';
import { Activity, ArrowUpRight, ChevronRight, Layers, PieChart, ShieldCheck, TrendingDown, TrendingUp, Wallet } from 'lucide-react';

const INTERVAL_MAP: Record<ReturnType<typeof rangeToQuery>['interval'], PerpsPnlInterval> = {
  '1h': PerpsPnlInterval.OneHour,
  '4h': PerpsPnlInterval.FourHours,
  '1d': PerpsPnlInterval.OneDay,
};

export default function PortfolioPage() {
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
  const health = marginRatio >= 0.7 ? { label: 'High risk', tone: 'text-red', bar: 'bg-red' }
    : marginRatio >= 0.4 ? { label: 'Elevated', tone: 'text-amber-300', bar: 'bg-amber-300' }
      : { label: 'Healthy', tone: 'text-green', bar: 'bg-green' };
  const bySymbol = new Map(markets.map((m) => [m.id, m]));

  return (
    <AccountPageGate state={account}>
      <div className="max-w-[1200px] mx-auto px-4 py-8 pb-24 md:pb-8 animate-fade-in">
        <PageHeader
          eyebrow="Account"
          title="Portfolio"
          description="Balances, open positions, equity and recent fills for your Polymarket account."
          actions={<>
            <Button asChild variant="secondary" size="sm"><Link href="/wallet"><Wallet aria-hidden="true" size={14} />Deposit</Link></Button>
            <Button asChild size="sm"><Link href={DEFAULT_TRADE_HREF}>The Terminal<ArrowUpRight aria-hidden="true" size={14} /></Link></Button>
          </>}
        />

        {/* Hero: account value, open PnL and margin health. */}
        <Card className="relative mb-4 overflow-hidden !p-0">
          <div aria-hidden className="pointer-events-none absolute -right-16 -top-24 h-64 w-64 rounded-full bg-brand/[0.07] blur-3xl" />
          <div className="relative grid gap-6 p-5 sm:p-7 lg:grid-cols-[1.3fr_1fr] lg:items-end">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-text-dim">Account value</p>
              <p className="mt-2 font-data text-4xl sm:text-5xl font-semibold tracking-[-0.03em] tabular-nums">{usd(balance)}</p>
              <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                <span className={clsx(
                  'inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-semibold tabular-nums',
                  positions.length === 0 ? 'bg-white/[0.05] text-text-dim' : totalPnl >= 0 ? 'bg-green/10 text-green' : 'bg-red/10 text-red',
                )}>
                  {positions.length === 0 ? 'No open positions' : <>{totalPnl >= 0 ? <TrendingUp aria-hidden="true" size={12} /> : <TrendingDown aria-hidden="true" size={12} />}{signedUsd(totalPnl)} unrealized</>}
                </span>
                <span className="text-text-dim">pUSD on Polymarket Perps</span>
              </div>
            </div>
            <div className="rounded-[var(--radius-control)] border border-white/[0.07] bg-black/20 p-4">
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 text-text-muted"><ShieldCheck aria-hidden="true" size={13} />Margin ratio</span>
                <span className={clsx('font-semibold', positions.length ? health.tone : 'text-text-dim')}>
                  {positions.length ? `${(marginRatio * 100).toFixed(1)}% · ${health.label}` : '—'}
                </span>
              </div>
              <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-white/[0.06]" role="meter" aria-label="Margin ratio"
                aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(marginRatio * 100)}>
                <div className={clsx('h-full rounded-full transition-[width] duration-700', health.bar)} style={{ width: `${Math.max(positions.length ? 2 : 0, marginRatio * 100)}%` }} />
              </div>
              <p className="mt-2 text-micro text-text-dim">Maintenance margin as a share of account value. Positions are liquidated as it approaches 100%.</p>
            </div>
          </div>
        </Card>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
          {[
            { label: 'Available', value: usd(wallet?.availableBalance), icon: Wallet },
            { label: 'Margin used', value: usd(wallet?.marginUsed), icon: Layers },
            { label: 'Unrealized PnL', value: positions.length ? signedUsd(totalPnl) : '—', icon: Activity, positive: positions.length ? totalPnl >= 0 : undefined },
            { label: 'Open positions', value: String(positions.length), icon: PieChart },
          ].map(({ label, value, icon: Icon, positive }) => (
            <Card key={label} className="relative">
              <Icon aria-hidden="true" size={15} className="absolute right-4 top-4 text-text-ghost" />
              <Stat label={label} value={value} positive={positive} />
            </Card>
          ))}
        </div>

        {stats && (
          <Card padding={false} className="mb-8">
            <dl className="grid grid-cols-2 sm:grid-cols-4 divide-white/[0.06] sm:divide-x">
              {[
                { label: 'Total fills', value: stats.totalTrades.toLocaleString() },
                { label: 'Fees paid', value: usd(stats.totalFees) },
                { label: 'Maker share', value: `${(stats.winRate * 100).toFixed(0)}%` },
                { label: '7d volume', value: `$${(stats.volume7d ?? 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}` },
              ].map(({ label, value }) => (
                <div key={label} className="px-4 py-3.5">
                  <dt className="text-[10px] font-semibold uppercase tracking-[0.14em] text-text-dim">{label}</dt>
                  <dd className="mt-1 font-data text-sm font-medium tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
          </Card>
        )}

        <section aria-labelledby="equity-heading" className="mb-8">
          <h2 id="equity-heading" className="mb-3 text-sm font-semibold">Equity</h2>
          <Card className="h-[300px]" padding={false}>
            <EquityChart points={equityPoints} loading={equityLoading} range={equityRange} onRangeChange={handleRangeChange} />
          </Card>
        </section>

        <section aria-labelledby="positions-heading" className="mb-8">
          <div className="mb-3 flex items-center justify-between">
            <h2 id="positions-heading" className="flex items-center gap-2 text-sm font-semibold">
              Positions
              <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-micro font-medium text-text-muted tabular-nums">{positions.length}</span>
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
                          'w-12 shrink-0 rounded-md py-0.5 text-center text-[10px] font-bold uppercase tracking-wider',
                          f.side === 'buy' ? 'bg-green/10 text-green' : 'bg-red/10 text-red',
                        )}>{f.side === 'buy' ? 'Long' : 'Short'}</span>
                        <div className="min-w-0">
                          <p className="truncate font-medium">{m?.symbol ?? `Market ${f.marketId}`}</p>
                          <p className="font-data text-xs text-text-muted tabular-nums">
                            {f.size.toLocaleString(undefined, { maximumFractionDigits: m?.quantityDecimals ?? 4 })} @ ${fmtPrice(f.price, m?.priceDecimals ?? 2)}
                          </p>
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <span className="rounded-full border border-white/[0.08] px-2 py-0.5 text-[10px] font-medium text-text-muted">{f.isMaker ? 'Maker' : 'Taker'}</span>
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
