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

const INTERVAL_MAP: Record<ReturnType<typeof rangeToQuery>['interval'], PerpsPnlInterval> = {
  '1h': PerpsPnlInterval.OneHour,
  '4h': PerpsPnlInterval.FourHours,
  '1d': PerpsPnlInterval.OneDay,
};

function fmtUsd(n: number) {
  return `$${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function PortfolioPage() {
  const account = useAccountData(15_000);
  const { wallet, positions, fills } = account;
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

  return (
    <AccountPageGate state={account}>
      <div className="max-w-[1200px] mx-auto px-4 py-8 animate-fade-in">
        <PageHeader
          eyebrow="Account"
          title="Portfolio"
          description="Balances, open positions, equity and recent fills for your Polymarket account."
          actions={<Button asChild size="sm"><Link href={DEFAULT_TRADE_HREF}>The Terminal</Link></Button>}
        />

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-8">
          <Card className="gradient-border">
            <Stat label="Total Balance" value={fmtUsd(wallet?.balancePusd ?? 0)} />
          </Card>
          <Card>
            <Stat label="Available" value={fmtUsd(wallet?.availableBalance ?? 0)} />
          </Card>
          <Card>
            <Stat label="Unrealized PnL" value={`${totalPnl >= 0 ? '+' : ''}$${totalPnl.toFixed(2)}`} positive={totalPnl >= 0} />
          </Card>
          <Card>
            <Stat label="Margin Used" value={fmtUsd(wallet?.marginUsed ?? 0)} />
          </Card>
        </div>

        {stats && (
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-8">
            <Card><Stat label="Total fills" value={String(stats.totalTrades)} /></Card>
            <Card><Stat label="Total fees" value={`$${stats.totalFees.toFixed(2)}`} /></Card>
            <Card><Stat label="Maker share" value={`${(stats.winRate * 100).toFixed(0)}%`} /></Card>
            <Card><Stat label="7d volume" value={`$${(stats.volume7d ?? 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}`} /></Card>
            <Card><Stat label="Open positions" value={String(stats.openPositions)} /></Card>
          </div>
        )}

        <Card className="mb-8 h-[280px]" padding={false}>
          <EquityChart
            points={equityPoints}
            loading={equityLoading}
            range={equityRange}
            onRangeChange={handleRangeChange}
          />
        </Card>

        <h2 className="text-lg font-medium mb-4">Positions</h2>
        <PositionsTable positions={positions} />

        {fills.length > 0 && (
          <>
            <h2 className="text-lg font-medium mb-4 mt-8">Recent fills</h2>
            <Card padding={false}>
              <div className="divide-y divide-border">
                {fills.slice(0, 10).map((f) => (
                  <div key={f.id} className="flex items-center justify-between px-4 py-3 text-sm">
                    <div className="flex items-center gap-3">
                      <span className={clsx('uppercase font-medium text-xs', f.side === 'buy' ? 'text-green' : 'text-red')}>{f.side}</span>
                      <span className="tabular-nums">{f.size.toFixed(4)} @ ${f.price.toFixed(2)}</span>
                      <span className="text-text-dim text-xs">{f.isMaker ? 'maker' : 'taker'}</span>
                    </div>
                    <span className="text-text-dim text-xs">{new Date(f.timestamp).toLocaleString()}</span>
                  </div>
                ))}
              </div>
            </Card>
          </>
        )}
      </div>
    </AccountPageGate>
  );
}
