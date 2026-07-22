'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import clsx from 'clsx';
import { useStore } from '@/lib/store';
import { api } from '@/lib/api';
import { PositionsTable } from '@/components/positions-table';
import { Card, Stat } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { DEFAULT_TRADE_HREF } from '@/lib/config';

export default function PortfolioPage() {
  const router = useRouter();
  const { token, positions, wallet, refreshPositions, refreshWallet } = useStore();
  const [stats, setStats] = useState<Awaited<ReturnType<typeof api.getPortfolioStats>> | null>(null);
  const [fills, setFills] = useState<Awaited<ReturnType<typeof api.getFills>>>([]);

  useEffect(() => {
    if (!token) { router.push('/auth/login'); return; }
    refreshPositions();
    refreshWallet();
    api.getPortfolioStats(token).then(setStats);
    api.getFills(token).then(setFills);
    const interval = setInterval(() => { refreshPositions(); refreshWallet(); }, 3000);
    return () => clearInterval(interval);
  }, [token, refreshPositions, refreshWallet, router]);

  if (!token) return null;

  const totalPnl = positions.reduce((s, p) => s + p.unrealizedPnl, 0);

  return (
    <div className="max-w-[1200px] mx-auto px-4 py-8 animate-fade-in">
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Portfolio</h1>
          <p className="text-text-muted text-sm mt-1">Your positions, PnL, and trading activity</p>
        </div>
        <Link href={DEFAULT_TRADE_HREF}><Button size="sm">Trade now</Button></Link>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-8">
        <Card className="gradient-border">
          <Stat label="Total Balance" value={`$${(wallet?.balancePusd ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}`} />
        </Card>
        <Card>
          <Stat label="Available" value={`$${(wallet?.availableBalance ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}`} />
        </Card>
        <Card>
          <Stat label="Unrealized PnL" value={`${totalPnl >= 0 ? '+' : ''}$${totalPnl.toFixed(2)}`} positive={totalPnl >= 0} />
        </Card>
        <Card>
          <Stat label="Margin Used" value={`$${(wallet?.marginUsed ?? 0).toFixed(2)}`} />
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

      <h2 className="text-lg font-medium mb-4">Open Positions</h2>
      <PositionsTable positions={positions} />

      {fills.length > 0 && (
        <>
          <h2 className="text-lg font-medium mb-4 mt-8">Recent Fills</h2>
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
  );
}
