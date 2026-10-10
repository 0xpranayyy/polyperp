'use client';

import { useEffect, useRef } from 'react';
import { useStore } from '@/lib/store';
import { useShallow } from 'zustand/react/shallow';
import { api } from '@/lib/api';
import { isNearLiquidation } from '@/lib/risk';
import { pushToast } from '@/lib/toast-store';
import { notifyBrowser } from '@/lib/browser-notify';
import { fmtPrice } from '@/lib/format-market';
import { reportLiquidationRisk } from '@/lib/email-client';

/** Toast when a position is within 5% of liquidation (respects Settings). */
export function LiquidationWatcher() {
  const { token, positions } = useStore(useShallow((s) => ({ token: s.token, positions: s.positions })));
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
          const dp = useStore.getState().markets.find((m) => m.id === p.marketId)?.priceDecimals ?? 2;
          const dist = Math.abs(p.markPrice - p.liquidationPrice);
          const msg = `Liquidation warning · ${p.symbol} ${p.side} — mark $${fmtPrice(p.markPrice, dp)} · liq $${fmtPrice(p.liquidationPrice, dp)} (distance $${fmtPrice(dist, dp)})`;
          pushToast(msg, 'error');
          notifyBrowser('PerpsX liquidation warning', msg, token);
          // Email too, if the wallet has a confirmed address (the server limits how often).
          reportLiquidationRisk({ marketId: p.marketId, symbol: p.symbol, side: p.side, size: p.size, leverage: p.leverage, markPrice: p.markPrice, liquidationPrice: p.liquidationPrice, margin: p.margin });
        }
      } catch {
        /* ignore */
      }
    })();

    return () => { cancelled = true; };
  }, [token, positions]);

  return null;
}
