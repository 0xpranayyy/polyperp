'use client';

import { Receipt } from 'lucide-react';
import clsx from 'clsx';
import { EmptyState } from '@/components/ui';
import type { Fill } from '@polyperp/shared';
import { fmtPrice } from '@/lib/format-market';

export function FillsPanel({ fills, priceDecimals = 2 }: { fills: Fill[]; priceDecimals?: number }) {
  if (fills.length === 0) {
    return <EmptyState icon={Receipt} title="No fills yet" description="Completed orders will appear here." />;
  }

  return (
    <div className="flex flex-col h-full text-xs font-data">
      <div className="grid grid-cols-5 px-3 py-2 text-text-dim border-b border-border">
        <span>Side</span>
        <span className="text-right">Price</span>
        <span className="text-right">Size</span>
        <span className="text-right">Fee</span>
        <span className="text-right">Time</span>
      </div>
      <div className="flex-1 overflow-y-auto">
        {fills.map((f) => (
          <div key={f.id} className="grid grid-cols-5 px-3 py-1.5 hover:bg-surface-2/50">
            <span className={clsx('font-medium', f.side === 'buy' ? 'text-green' : 'text-red')}>
              {f.side === 'buy' ? 'Buy' : 'Sell'}<span className="text-text-dim" title={f.isMaker ? 'Maker' : 'Taker'}>{f.isMaker ? ' · M' : ' · T'}</span>
            </span>
            <span className="text-right tabular-nums">{fmtPrice(f.price, priceDecimals)}</span>
            <span className="text-right tabular-nums text-text-muted">{f.size.toFixed(4)}</span>
            <span className="text-right tabular-nums text-text-dim">${f.fee.toFixed(4)}</span>
            <span className="text-right tabular-nums text-text-dim">
              {new Date(f.timestamp).toLocaleTimeString()}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
