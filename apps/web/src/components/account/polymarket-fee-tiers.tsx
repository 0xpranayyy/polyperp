'use client';

import { useCallback, useEffect, useState } from 'react';
import type { PerpsFeeScheduleEntry } from '@polymarket/client';
import { RefreshCw } from 'lucide-react';
import { api } from '@/lib/api';
import { Card } from '@/components/ui';

function ratePercent(value: string | number) {
  const rate = Number(value);
  if (!Number.isFinite(rate)) return '—';
  return `${(rate * 100).toFixed(4).replace(/0+$/, '').replace(/\.$/, '')}%`;
}

function volumeLabel(value: string | number) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return '—';
  return amount === 0 ? '$0' : `$${new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 0 }).format(amount)}`;
}

export function PolymarketFeeTiers() {
  const [schedule, setSchedule] = useState<PerpsFeeScheduleEntry[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      setSchedule(await api.getPerpsFeeSchedule());
    } catch {
      setSchedule(null);
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const perpsSchedule = schedule?.find((entry) => entry.tiers.length > 0);
  const tiers = perpsSchedule?.tiers ?? [];
  return (
    <Card padding={false} className="mb-8 overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-4 sm:px-5">
        <div>
          <p className="text-sm font-semibold">Polymarket Perps fee schedule</p>
          <p className="mt-1 text-xs text-text-muted">Polymarket exchange rates · published 30-day volume thresholds</p>
        </div>
        <div className="flex items-center gap-3">
          <button type="button" onClick={() => void load()} disabled={loading} aria-label="Refresh fee schedule"
            className="focus-ring rounded-lg border border-border p-2 text-text-muted transition-colors hover:text-white disabled:opacity-50">
            <RefreshCw aria-hidden="true" size={14} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {loading && !schedule ? (
        <div className="space-y-3 px-4 py-5 sm:px-5" aria-label="Loading Polymarket fee tiers" aria-busy="true">
          <div className="h-4 w-48 animate-pulse rounded bg-white/[0.06]" />
          <div className="h-8 animate-pulse rounded bg-white/[0.04]" />
        </div>
      ) : failed || tiers.length === 0 ? (
        <div className="px-4 py-5 text-sm text-text-muted sm:px-5">
          Fee tiers are unavailable from Polymarket right now. Refresh to try again.
        </div>
      ) : (
        <>
          <div className="data-table-scroll">
            <table className="data-table w-full min-w-[480px] text-left text-xs">
              <thead className="text-text-dim">
                <tr className="border-b border-border">
                  <th scope="col" className="px-4 py-3 font-medium sm:px-5">30-day volume threshold</th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">Taker fee</th>
                  <th scope="col" className="px-4 py-3 text-right font-medium sm:px-5">Maker fee</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {tiers.map((tier, index) => {
                  const makerRate = Number(tier.makerFeeRate);
                  return (
                    <tr key={`${tier.minVolume30d}-${index}`}>
                      <th scope="row" className="px-4 py-3 font-data font-medium tabular-nums sm:px-5">
                        {volumeLabel(tier.minVolume30d)}+
                      </th>
                      <td className="px-4 py-3 text-right font-data tabular-nums">{ratePercent(tier.takerFeeRate)}</td>
                      <td className="px-4 py-3 text-right font-data tabular-nums sm:px-5">
                        {makerRate < 0
                          ? <span className="text-green">{ratePercent(tier.makerFeeRate)} rebate</span>
                          : ratePercent(tier.makerFeeRate)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="border-t border-border px-4 py-3 text-[11px] leading-relaxed text-text-dim sm:px-5">
            This is Polymarket’s published Perps fee schedule. The volume thresholds describe schedule bands; this table does not report this account’s verified Perps volume or earned tier. Polymarket may apply a different schedule to some beta accounts. Volume tiers are recalculated daily in UTC. A negative maker rate is a maker rebate, not a taker fee. PerpsX adds no platform trading fee. The Polymarket <a className="text-text-muted underline underline-offset-2 hover:text-white" href="https://docs.polymarket.com/programs/taker-rebates" target="_blank" rel="noreferrer">Taker Rebate Program</a> is for qualifying outcome-market trades and is separate from Perps fees; its eligibility and payouts are not shown here.
          </p>
        </>
      )}
    </Card>
  );
}
