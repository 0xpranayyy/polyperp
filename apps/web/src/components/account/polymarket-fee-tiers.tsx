'use client';

import { useCallback, useEffect, useState } from 'react';
import type { PerpsFeeScheduleEntry } from '@polymarket/client';
import { Check, RefreshCw } from 'lucide-react';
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

/** `feeTier` is an index into the current venue schedule. Invalid values must
 * not be clamped to the highest tier, which can falsely imply enormous volume. */
export function currentFeeTierIndex(feeTier: number | undefined, tierCount: number): number {
  return typeof feeTier === 'number' && Number.isInteger(feeTier)
    && feeTier >= 0 && feeTier < tierCount
    ? feeTier
    : -1;
}

export function PolymarketFeeTiers({ feeTier }: { feeTier?: number }) {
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
  const currentIndex = currentFeeTierIndex(feeTier, tiers.length);
  const current = currentIndex >= 0 ? tiers[currentIndex] : null;

  return (
    <Card padding={false} className="mb-8 overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-4 sm:px-5">
        <div>
          <p className="text-sm font-semibold">Polymarket Perps fee tiers</p>
          <p className="mt-1 text-xs text-text-muted">Live Perps exchange rates · trailing 30-day volume thresholds</p>
        </div>
        <div className="flex items-center gap-3">
          {current && (
            <div className="text-right">
              <p className="text-[10px] uppercase tracking-[0.12em] text-text-dim">Current fee schedule</p>
              <p className="mt-1 font-data text-sm font-medium tabular-nums">
                {volumeLabel(current.minVolume30d)} tier
              </p>
            </div>
          )}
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
                  <th scope="col" className="px-4 py-3 font-medium sm:px-5">30-day volume</th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">Taker fee</th>
                  <th scope="col" className="px-4 py-3 text-right font-medium sm:px-5">Maker fee</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {tiers.map((tier, index) => {
                  const makerRate = Number(tier.makerFeeRate);
                  const isCurrent = index === currentIndex;
                  return (
                    <tr key={`${tier.minVolume30d}-${index}`} className={isCurrent ? 'bg-lime/[0.055]' : ''}>
                      <th scope="row" className="px-4 py-3 font-data font-medium tabular-nums sm:px-5">
                        <span className="inline-flex items-center gap-2">
                          {isCurrent && <Check aria-label="Current account tier" size={13} className="text-lime" />}
                          {volumeLabel(tier.minVolume30d)}+
                        </span>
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
            Rates and the applicable fee schedule come from Polymarket. Some accounts created during the Perps beta may temporarily receive top-tier rates regardless of trailing 30-day volume, so the highlighted schedule is not proof that this account reached its volume threshold. Polymarket recalculates volume tiers daily in UTC. A negative maker rate is a maker rebate, not a taker rebate. PerpsX adds no platform trading fee. The Polymarket <a className="text-text-muted underline underline-offset-2 hover:text-white" href="https://docs.polymarket.com/programs/taker-rebates" target="_blank" rel="noreferrer">Taker Rebate Program</a> applies to qualifying outcome-market trades and is separate from Perps fees; its eligibility and payouts are not shown here.
          </p>
        </>
      )}
    </Card>
  );
}
