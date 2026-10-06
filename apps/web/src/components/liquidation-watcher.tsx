'use client';

import { useEffect, useRef } from 'react';
import { useStore } from '@/lib/store';
import { api } from '@/lib/api';
import { isNearLiquidation } from '@/lib/risk';
import { pushToast } from '@/lib/toast-store';
import { notifyBrowser } from '@/lib/browser-notify';

/** Toast when a position is within 5% of liquidation (respects Settings). */
export function LiquidationWatcher() {
  const { token, positions } = useStore();
  const warned = useRef(new Set<string>());

  useEffect(() => {
    if (!token || positions.length === 0) return;

    let cancelled = false;
    void (async () => {
      try {
        const settings = await api.getSettings(token);
        if (cancelled || !settings.notifications.liquidationWarnings) return;

        for (const p of positions) {
          if (!isNearLiquidation(p.markPrice, p.liquidationPrice, p.side)) {
            warned.current.delete(p.id);
            continue;
          }
          if (warned.current.has(p.id)) continue;
          warned.current.add(p.id);
          const dist = Math.abs(p.markPrice - p.liquidationPrice);
          const msg = `Liquidation warning · ${p.symbol} ${p.side} — mark $${p.markPrice.toFixed(2)} · liq $${p.liquidationPrice.toFixed(2)} (distance $${dist.toFixed(2)})`;
          pushToast(msg, 'error');
          notifyBrowser('PerpsX liquidation warning', msg, token);
        }
      } catch {
        /* ignore */
      }
    })();

    return () => { cancelled = true; };
  }, [token, positions]);

  return null;
}
