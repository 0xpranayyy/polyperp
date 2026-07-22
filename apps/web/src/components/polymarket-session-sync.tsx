'use client';

import { useEffect } from 'react';
import { useStore } from '@/lib/store';
import { api } from '@/lib/api';
import { pushToast } from '@/lib/toast-store';
import { captureException } from '@/lib/observability';
import { notifyBrowser } from '@/lib/browser-notify';
import { getActiveSession, onSessionEvent } from '@/lib/polymarket/session';
import { perpsOrderToOrder, portfolioToPositions, portfolioToWallet, sessionFillToFill } from '@/lib/polymarket/adapters';

/** Reconcile local state from Polymarket session events (order, fill, portfolio). */
export function PolymarketSessionSync() {
  const { token, markets, refreshWallet, refreshPositions, refreshFills, updateOrder } = useStore();

  useEffect(() => {
    if (!token || !getActiveSession()) return undefined;

    return onSessionEvent((event) => {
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

        if (event.type === 'portfolio') {
          const portfolio = event.payload;
          useStore.setState({
            wallet: portfolioToWallet(portfolio),
            positions: portfolioToPositions(portfolio, useStore.getState().markets),
          });
          return;
        }

        if (event.type === 'fill') {
          void api.getSettings(token).then((settings) => {
            if (!settings.notifications.fillNotifications) return;
            for (const fill of event.payload) {
              const market = markets.find((m) => m.instrumentId === fill.instrumentId);
              const mapped = sessionFillToFill(fill, market?.id ?? String(fill.instrumentId));
              useStore.setState((s) => ({
                recentFills: [mapped, ...s.recentFills.filter((f) => f.id !== mapped.id)].slice(0, 100),
              }));
              const sym = market?.symbol ?? String(fill.instrumentId);
              pushToast(
                `Fill · ${mapped.side} ${mapped.size} ${sym} @ $${mapped.price.toFixed(2)}`,
                'success',
              );
              notifyBrowser(
                'PerpsX fill',
                `${mapped.side} ${mapped.size} ${sym} @ $${mapped.price.toFixed(2)}`,
                token,
              );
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
          void refreshFills();
        }
      } catch (err) {
        captureException(err, { source: 'session-event', type: event.type });
      }
    });
  }, [token, markets, refreshWallet, refreshPositions, refreshFills, updateOrder]);

  return null;
}
