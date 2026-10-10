'use client';

import { useEffect } from 'react';
import { useStore } from '@/lib/store';
import { usePriceAlerts } from '@/lib/price-alert-store';
import { isTriggered } from '@/lib/price-alerts';
import { loadSettings } from '@/lib/settings-store';
import { pushToast } from '@/lib/toast-store';
import { notifyBrowser } from '@/lib/browser-notify';
import { playSound, primeAudioOnGesture } from '@/lib/sounds';
import { fmtPrice } from '@/lib/format-market';

/**
 * Checks price alerts against live mark prices. Subscribes to the store
 * outside React, so price ticks never re-render anything here.
 */
export function PriceAlertWatcher() {
  useEffect(() => {
    usePriceAlerts.getState().load();
    primeAudioOnGesture();
    const check = (markets: ReturnType<typeof useStore.getState>['markets']) => {
      const { alerts, markTriggered } = usePriceAlerts.getState();
      if (!alerts.some((a) => a.triggeredAt == null)) return;
      const token = useStore.getState().token;
      if (!loadSettings(token).notifications.priceAlerts) return;
      for (const a of alerts) {
        const m = markets.find((x) => x.id === a.marketId);
        if (!m || !isTriggered(a, m.markPrice)) continue;
        markTriggered(a.id);
        const text = `${a.symbol} is ${a.direction === 'above' ? 'at or above' : 'at or below'} $${fmtPrice(a.price, m.priceDecimals ?? 2)} (mark $${fmtPrice(m.markPrice, m.priceDecimals ?? 2)})`;
        pushToast(`Price alert · ${text}`, 'info');
        notifyBrowser('PerpsX price alert', text, token);
        playSound('alert');
      }
    };
    check(useStore.getState().markets);
    const onApplied = (e: Event) => { if ((e as CustomEvent<{ key: string }>).detail?.key === 'alerts') usePriceAlerts.getState().reload(); };
    window.addEventListener('px:prefs-applied', onApplied);
    const unsub = useStore.subscribe((s, prev) => { if (s.markets !== prev.markets) check(s.markets); });
    return () => { unsub(); window.removeEventListener('px:prefs-applied', onApplied); };
  }, []);
  return null;
}
