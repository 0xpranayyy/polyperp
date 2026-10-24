'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { usePrivy } from '@privy-io/react-auth';
import { REWARDS_CONFIG } from '@polyperp/shared';
import { useStore } from '@/lib/store';
import { useBetaClientStatus } from '@/lib/beta-client';
import { pushToast } from '@/lib/toast-store';
import {
  captureReferral,
  fillKey,
  fillToClaim,
  loadSyncedKeys,
  rewardsApi,
  rewardsEnabled,
  rewardsFillSyncEnabled,
  RewardsApiError,
  saveSyncedKeys,
  useRewardsStore,
} from '@/lib/rewards-client';

const SYNC_INTERVAL_MS = 60_000;
const FIRST_SYNC_DELAY_MS = 5_000;

const fmt = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 });

/**
 * Reports the trader's own fills to the rewards server once a minute.
 *
 * Reads the fill list with `getState()` on a timer instead of subscribing, so
 * live price ticks and fill events never schedule extra work — the trade page
 * was once rate-limited by effects re-running on every tick (see cf971a6).
 * Talks only to /api/rewards; it never calls Polymarket.
 */
export function RewardsSync() {
  const pathname = usePathname();
  const { authenticated, user } = usePrivy();
  const betaStatus = useBetaClientStatus();
  const status = useRewardsStore((s) => s.status);
  const sessionAddress = useRewardsStore((s) => s.address);
  const refresh = useRewardsStore((s) => s.refresh);
  const connected = user?.wallet?.address?.toLowerCase() ?? null;

  useEffect(() => {
    if (!rewardsEnabled()) return;
    captureReferral(window.location.search);
  }, [pathname]);

  useEffect(() => {
    if (!rewardsEnabled() || !authenticated) return;
    void refresh();
  }, [authenticated, connected, refresh]);

  const active = betaStatus === 'active' && status === 'joined' && !!sessionAddress && sessionAddress === connected;

  useEffect(() => {
    if (!active || !sessionAddress || !rewardsFillSyncEnabled()) return;
    let cancelled = false;
    let running = false;

    const sync = async () => {
      if (running || cancelled || document.visibilityState === 'hidden') return;
      running = true;
      try {
        const synced = loadSyncedKeys(sessionAddress);
        const oldest = Date.now() - REWARDS_CONFIG.maxFillAgeMs + 60_000;
        const pending = useStore.getState().recentFills
          .filter((f) => !f.isLiquidation && !f.isSettlement)
          .map(fillToClaim)
          .filter((c) => c.tradeId && Number.isFinite(c.instrumentId) && c.timestamp > oldest && !synced.has(fillKey(c)))
          .slice(0, REWARDS_CONFIG.maxBatch);
        if (!pending.length) return;

        const tierBefore = useRewardsStore.getState().profile?.tier.tier;
        const result = await rewardsApi.postFills(pending);
        if (cancelled) return;
        // Accepted and permanently rejected fills are done; deferred ones are retried next tick.
        const deferred = new Set(result.deferred.map(fillKey));
        for (const c of pending) if (!deferred.has(fillKey(c))) synced.add(fillKey(c));
        saveSyncedKeys(sessionAddress, synced);

        if (result.awarded > 0) pushToast(`+${fmt(result.awarded)} points earned`, 'success');
        for (const a of result.newAchievements) pushToast(`Achievement unlocked: ${a.title} (+${fmt(a.points)})`, 'success');
        for (const q of result.questsCompleted) pushToast(`Quest complete: ${q.title} (+${fmt(q.points)})`, 'success');
        if (tierBefore && result.tier.tier !== tierBefore) {
          pushToast(`Promoted to ${result.tier.label}: your volume now earns ×${result.tier.multiplier.toFixed(2)}`, 'success');
        }
        if (result.accepted > 0) void refresh({ force: true });
      } catch (err) {
        // Session expired or the user left on another device: fall back to the signed-out state.
        if (err instanceof RewardsApiError && (err.status === 401 || err.status === 403)) void refresh({ force: true });
      } finally {
        running = false;
      }
    };

    const first = window.setTimeout(sync, FIRST_SYNC_DELAY_MS);
    const timer = window.setInterval(sync, SYNC_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [active, sessionAddress, refresh]);

  return null;
}
