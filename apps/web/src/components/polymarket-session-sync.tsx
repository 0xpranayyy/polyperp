'use client';

import { useEffect } from 'react';
import { useStore } from '@/lib/store';
import { useShallow } from 'zustand/react/shallow';
import { api } from '@/lib/api';
import { pushToast } from '@/lib/toast-store';
import { captureException } from '@/lib/observability';
import { notifyBrowser } from '@/lib/browser-notify';
import { getActiveSession, onSessionEvent } from '@/lib/polymarket/session';
import { perpsOrderToOrder, portfolioToPositions, portfolioToWallet, sessionFillToFill } from '@/lib/polymarket/adapters';
import { fmtPrice } from '@/lib/format-market';

/** Reconcile local state from Polymarket session events (order, fill, portfolio). */
export function PolymarketSessionSync() {
  const { token, markets, refreshWallet, refreshPositions, refreshFills, updateOrder } = useStore(useShallow((s) => ({ token: s.token, markets: s.markets, refreshWallet: s.refreshWallet, refreshPositions: s.refreshPositions, refreshFills: s.refreshFills, updateOrder: s.updateOrder })));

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
              const text = `${mapped.side === 'buy' ? 'Bought' : 'Sold'} ${mapped.size} ${sym} at $${fmtPrice(mapped.price, market?.priceDecimals ?? 2)}`;
              pushToast(`Filled · ${text}`, 'success');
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
          void refreshFills();
        }
      } catch (err) {
        captureException(err, { source: 'session-event', type: event.type });
      }
    });
  }, [token, markets, refreshWallet, refreshPositions, refreshFills, updateOrder]);

  return null;
}
