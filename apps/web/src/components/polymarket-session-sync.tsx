'use client';

import { useEffect } from 'react';
import { useStore } from '@/lib/store';
import { useShallow } from 'zustand/react/shallow';
import { api } from '@/lib/api';
import { pushToast } from '@/lib/toast-store';
import { captureException } from '@/lib/observability';
import { notifyBrowser } from '@/lib/browser-notify';
import { getSessionMeta, onSessionEvent } from '@/lib/polymarket/session';
import { perpsOrderToOrder, portfolioToPositions, portfolioToWallet, sessionFillToFill } from '@/lib/polymarket/adapters';
import { fmtPrice } from '@/lib/format-market';
import { trackFills } from '@/lib/activity-client';
import { useNotifications } from '@/lib/notification-store';
import { playSound } from '@/lib/sounds';
import { describeNotification, URGENT_TYPES } from '@/lib/notifications';

/** Reconcile local state from Polymarket session events (order, fill, portfolio). */
export function PolymarketSessionSync() {
  const { token, markets, refreshWallet, refreshPositions, refreshFills, updateOrder } = useStore(useShallow((s) => ({ token: s.token, markets: s.markets, refreshWallet: s.refreshWallet, refreshPositions: s.refreshPositions, refreshFills: s.refreshFills, updateOrder: s.updateOrder })));

  useEffect(() => {
    if (!token) return undefined;

    // Subscribe before async restore completes. Only apply events from the
    // currently authenticated signer, including after a socket reconnect.
    return onSessionEvent((event) => {
      if (useStore.getState().token !== token || !getSessionMeta(token).connected) return;
      try {
        if (event.type === 'resync') {
          void refreshWallet();
          void refreshPositions();
          void refreshFills();
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('perpsx:orders'));
          }
          return;
        }

        if (event.type === 'notification') {
          const ev = event as unknown as { payload: Record<string, unknown>; timestamp?: number };
          const added = useNotifications.getState().push(ev.payload, ev.timestamp);
          if (added && URGENT_TYPES.has(added.type)) {
            const m = markets.find((x) => x.instrumentId === added.instrumentId);
            const v = describeNotification(added, m?.symbol ?? 'a market', (p) => fmtPrice(p, m?.priceDecimals ?? 2));
            pushToast(`${v.title} · ${v.body}`, v.tone === 'bad' ? 'error' : 'info');
            if (v.tone === 'bad') playSound('warning');
          }
          return;
        }
        if (event.type === 'portfolio') {
          const portfolio = event.payload;
          useStore.setState({
            wallet: portfolioToWallet(portfolio),
            positions: portfolioToPositions(portfolio, useStore.getState().markets),
          });
          return;
        }

        if (event.type === 'fill') {
          // Reported for the team dashboard whether or not fill notifications are on.
          for (const fill of event.payload) {
            const market = markets.find((m) => m.instrumentId === fill.instrumentId);
            trackFills(token, [sessionFillToFill(fill, market?.id ?? String(fill.instrumentId))], () => market?.symbol ?? String(fill.instrumentId));
          }
          void refreshFills();
          void api.getSettings(token).then((settings) => {
            if (useStore.getState().token !== token || !getSessionMeta(token).connected || !settings.notifications.fillNotifications) return;
            for (const fill of event.payload) {
              const market = markets.find((m) => m.instrumentId === fill.instrumentId);
              const mapped = sessionFillToFill(fill, market?.id ?? String(fill.instrumentId));
              useStore.setState((s) => ({
                recentFills: [mapped, ...s.recentFills.filter((f) => f.id !== mapped.id)].slice(0, 100),
              }));
              const sym = market?.symbol ?? String(fill.instrumentId);
              const text = `${mapped.side === 'buy' ? 'Bought' : 'Sold'} ${mapped.size} ${sym} at $${fmtPrice(mapped.price, market?.priceDecimals ?? 2)}`;
              pushToast(`Filled · ${text}`, 'success');
              playSound('fill');
              notifyBrowser('PerpsX fill', text, token);
            }
          });
          void refreshWallet();
          void refreshPositions();
          return;
        }

        if (event.type === 'order') {
          const market = markets.find((m) => m.instrumentId === event.payload.instrumentId);
          const mapped = perpsOrderToOrder(event.payload, market?.id ?? String(event.payload.instrumentId));
          updateOrder(mapped);
          void refreshWallet();
          void refreshPositions();
          if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('perpsx:orders'));
          void refreshFills();
        }
      } catch (err) {
        captureException(err, { source: 'session-event', type: event.type });
      }
    });
  }, [token, markets, refreshWallet, refreshPositions, refreshFills, updateOrder]);

  return null;
}
