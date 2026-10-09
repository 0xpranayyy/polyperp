'use client';

import { Percent, Receipt } from 'lucide-react';
import { useEffect, useState } from 'react';
import clsx from 'clsx';
import type { Fill, FundingPayment } from '@polyperp/shared';
import { useStore } from '@/lib/store';
import { api } from '@/lib/api';
import { downloadCsv } from '@/lib/csv';
import { getFeatureFlags } from '@/lib/feature-flags';
import { useAccountData } from '@/hooks/use-account-data';
import { AccountPageGate } from '@/components/account-page-gate';
import { Card, Tabs, Badge, EmptyState, PageHeader } from '@/components/ui';
import { Button } from '@/components/ui';

export default function HistoryPage() {
  const account = useAccountData();
  const { markets } = useStore();
  const [tab, setTab] = useState<'fills' | 'funding'>('fills');
  const [fills, setFills] = useState<Fill[]>([]);
  const [funding, setFunding] = useState<FundingPayment[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const flags = getFeatureFlags();

  useEffect(() => {
    if (!account.token || !account.canTrade) return;
    setHistoryLoading(true);
    api.getHistory(account.token)
      .then(({ fills: f, funding: fp }) => { setFills(f); setFunding(fp); })
      .catch(() => { setFills(account.fills); setFunding([]); })
      .finally(() => setHistoryLoading(false));
  }, [account.token, account.canTrade, account.fills]);

  const symbol = (marketId: string) => markets.find((m) => m.id === marketId)?.symbol ?? marketId;

  const exportCurrent = () => {
    if (tab === 'fills') {
      downloadCsv(
        `perpsx-fills-${new Date().toISOString().slice(0, 10)}.csv`,
        ['id', 'market', 'side', 'size', 'price', 'fee', 'maker', 'timestamp'],
        fills.map((f) => [f.id, symbol(f.marketId), f.side, f.size, f.price, f.fee, f.isMaker, f.timestamp]),
      );
    } else {
      downloadCsv(
        `perpsx-funding-${new Date().toISOString().slice(0, 10)}.csv`,
        ['id', 'market', 'rate', 'amount', 'timestamp'],
        funding.map((p) => [p.id, symbol(p.marketId), p.rate, p.amount, p.timestamp]),
      );
    }
  };

  return (
    <AccountPageGate state={account}>
      <div className="max-w-[900px] mx-auto px-4 py-8 pb-24 md:pb-8 animate-fade-in">
        <PageHeader
          eyebrow="Account"
          title="History"
          description="Every fill and funding payment on your account."
          actions={flags.csvExport && !historyLoading
            ? <Button variant="secondary" size="sm" onClick={exportCurrent}>Export CSV</Button>
            : undefined}
        />

        <Tabs
          tabs={[
            { id: 'fills', label: `Fills (${fills.length})` },
            { id: 'funding', label: `Funding (${funding.length})` },
          ]}
          active={tab}
          onChange={(id) => setTab(id as 'fills' | 'funding')}
        />

        <div className="mt-4">
          {historyLoading ? (
            <Card className="py-12 text-center text-sm text-text-muted">Loading…</Card>
          ) : tab === 'fills' ? (
            <Card padding={false}>
              {fills.length === 0 ? (
                <EmptyState icon={Receipt} title="No fills yet" description="Open The Terminal and place an order to get started." />
              ) : (
                <div className="divide-y divide-border">
                  {fills.map((f) => (
                    <div key={f.id} className="flex items-center justify-between px-4 py-3 hover:bg-surface-2/50">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium">{symbol(f.marketId)}</span>
                          <Badge variant={f.side === 'buy' ? 'green' : 'red'}>{f.side}</Badge>
                          {f.isMaker && <Badge variant="default">maker</Badge>}
                        </div>
                        <p className="text-xs text-text-dim mt-0.5">{new Date(f.timestamp).toLocaleString()}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-sm tabular-nums">{f.size} @ ${f.price.toLocaleString(undefined, { maximumFractionDigits: 2 })}</p>
                        <p className="text-xs text-text-dim tabular-nums">Fee ${f.fee.toFixed(4)}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          ) : (
            <Card padding={false}>
              {funding.length === 0 ? (
                <EmptyState icon={Percent} title="No funding payments yet" description="Funding transfers will appear after you hold an open position." />
              ) : (
                <div className="divide-y divide-border">
                  {funding.map((p) => (
                    <div key={p.id} className="flex items-center justify-between px-4 py-3 hover:bg-surface-2/50">
                      <div>
                        <p className="text-sm font-medium">{symbol(p.marketId)}</p>
                        <p className="text-xs text-text-dim mt-0.5">{new Date(p.timestamp).toLocaleString()}</p>
                      </div>
                      <div className="text-right">
                        <p className={clsx('text-sm tabular-nums font-medium', p.amount >= 0 ? 'text-green' : 'text-red')}>
                          {p.amount >= 0 ? '+' : ''}${p.amount.toFixed(4)}
                        </p>
                        <p className="text-xs text-text-dim tabular-nums">Rate {(p.rate * 100).toFixed(4)}%</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}
        </div>
      </div>
    </AccountPageGate>
  );
}
