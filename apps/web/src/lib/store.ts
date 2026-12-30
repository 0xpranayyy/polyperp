'use client';

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Market, Position, Wallet, OrderBook, Trade, Fill, Order, UserProfile } from '@polyperp/shared';
import { trackFills } from './activity-client';
import { isRateLimited, isRateLimitError, noteRateLimited, retryAfterSeconds } from './rate-limit';
import { refreshWalletAccountDataInBackground } from './wallet-account-refresh';
import { isAccountScopeChange } from './account-scope';

interface AppState {
  token: string | null;
  user: UserProfile | null;
  _hasHydrated: boolean;
  setHasHydrated: () => void;
  sessionSyncing: boolean;
  sessionSyncingSigner: string | null;
  sessionSyncStage: 'verifying_access' | 'preparing_wallet' | 'restoring_session' | 'finishing_sign_in' | null;
  setSessionSyncing: (syncing: boolean, signer?: string, stage?: AppState['sessionSyncStage']) => void;
  /** Prevent automatic auth sync from silently undoing an explicit user logout. */
  authSyncPausedFor: string | null;
  setAuthSyncPausedFor: (identity: string | null) => void;
  /** A new signer needs a Polymarket wallet created before a session can open. */
  walletSetupRequired: boolean;
  setWalletSetupRequired: (v: boolean) => void;
  walletSetupDismissedFor: string | null;
  setWalletSetupDismissedFor: (signer: string | null) => void;
  wallet: Wallet | null;
  markets: Market[];
  positions: Position[];
  selectedMarket: Market | null;
  orderBook: OrderBook | null;
  bookUpdatedAt: number | null;
  recentTrades: Trade[];
  recentFills: Fill[];
  pendingOrders: Order[];
  depthFeedLive: boolean;
  commandOpen: boolean;
  shortcutsOpen: boolean;
  orderPrefill: { price: number; side: 'buy' | 'sell' } | null;
  setCommandOpen: (open: boolean) => void;
  setShortcutsOpen: (open: boolean) => void;
  setOrderPrefill: (prefill: { price: number; side: 'buy' | 'sell' } | null) => void;
  signup: (email: string, password: string, displayName: string) => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  loginWithWallet: (result: { user: UserProfile; token: string }) => Promise<void>;
  logout: () => void;
  refreshUser: () => Promise<void>;
  refreshMarkets: () => Promise<void>;
  refreshWallet: () => Promise<void>;
  refreshPositions: () => Promise<void>;
  refreshFills: () => Promise<void>;
  selectMarket: (market: Market) => Promise<void>;
  refreshMarketDepth: (marketId: string) => Promise<void>;
  updateMarket: (market: Market) => void;
  mergeMarkets: (markets: Market[]) => void;
  setMarkets: (markets: Market[]) => void;
  setOrderBook: (book: OrderBook) => void;
  setDepthFeedLive: (live: boolean) => void;
  addPendingOrder: (order: Order) => void;
  reconcilePendingOrder: (clientOrderId: string, order: Order) => void;
  removePendingOrder: (clientOrderId: string) => void;
  addTrade: (trade: Trade) => void;
  addFill: (fill: Fill) => void;
  updateOrder: (order: Order) => void;
}

export const useStore = create<AppState>()(
  persist(
    (set, get) => ({
      token: null,
      user: null,
      _hasHydrated: false,
      setHasHydrated: () => set({ _hasHydrated: true }),
      sessionSyncing: false,
      sessionSyncingSigner: null,
      sessionSyncStage: null,
      authSyncPausedFor: null,
      setAuthSyncPausedFor: (identity) => set({ authSyncPausedFor: identity }),
      setSessionSyncing: (syncing, signer, stage) => set((state) => {
        const normalized = signer?.toLowerCase() ?? null;
        if (!syncing && normalized && state.sessionSyncingSigner !== normalized) return state;
        return {
          sessionSyncing: syncing,
          sessionSyncingSigner: syncing ? normalized : null,
          sessionSyncStage: syncing ? stage ?? state.sessionSyncStage : null,
        };
      }),
      walletSetupRequired: false,
      setWalletSetupRequired: (v) => set({ walletSetupRequired: v }),
      walletSetupDismissedFor: null,
      setWalletSetupDismissedFor: (signer) => set({ walletSetupDismissedFor: signer?.toLowerCase() ?? null }),
      wallet: null,
      markets: [],
      positions: [],
      selectedMarket: null,
      orderBook: null,
      bookUpdatedAt: null,
      recentTrades: [],
      recentFills: [],
      pendingOrders: [],
      depthFeedLive: false,
      commandOpen: false,
      shortcutsOpen: false,
      orderPrefill: null,
      setCommandOpen: (open) => set({ commandOpen: open }),
      setShortcutsOpen: (open) => set({ shortcutsOpen: open }),
      setOrderPrefill: (prefill) => set({ orderPrefill: prefill }),

      signup: async (email, password, displayName) => {
        const { api } = await import('./api');
        const { user, token } = await api.signup({ email, password, displayName });
        set({ token, user });
        await get().refreshWallet();
      },

      login: async (email, password) => {
        const { api } = await import('./api');
        const { user, token } = await api.login({ email, password });
        set({ token, user });
        await get().refreshWallet();
        await get().refreshPositions();
      },

      loginWithWallet: async (result) => {
        const accountChanged = isAccountScopeChange(get().token, result.token);
        set({
          token: result.token,
          user: result.user,
          ...(accountChanged ? { wallet: null, positions: [], recentFills: [], pendingOrders: [] } : {}),
        });
        // Authentication must not wait on market/account APIs. These refreshes
        // are non-critical and may be slow or unavailable while a session is
        // being restored; blocking here hid the approval/retry controls.
        refreshWalletAccountDataInBackground([
          () => get().refreshWallet(),
          () => get().refreshPositions(),
        ]);
      },

      logout: () => {
        // App sign-out ends this tab's in-memory session, but keeps the local
        // delegated key so the same browser can resume it without another
        // wallet approval. Revoke the key explicitly from Settings → Privacy.
        void import('@/lib/polymarket/session').then(({ closePolymarketSession }) => {
          void closePolymarketSession();
        });
        set({
          token: null,
          user: null,
          wallet: null,
          positions: [],
          recentFills: [],
          pendingOrders: [],
          walletSetupRequired: false,
          walletSetupDismissedFor: null,
          sessionSyncing: false,
          sessionSyncingSigner: null,
          sessionSyncStage: null,
        });
      },

      refreshUser: async () => {
        const { token } = get();
        if (!token) return;
        const { api } = await import('./api');
        const user = await api.getMe(token);
        if (get().token === token) set({ user });
      },

      refreshMarkets: async () => {
        if (isRateLimited()) return;
        try {
          const { api } = await import('./api');
          const markets = await api.getMarkets();
          set({ markets });
        } catch (err) {
          if (isRateLimitError(err)) noteRateLimited(retryAfterSeconds(err));
          console.error('[refreshMarkets]', err);
        }
      },

      refreshWallet: async () => {
        const { token } = get();
        if (!token || isRateLimited()) return;
        try {
          const { api } = await import('./api');
          const wallet = await api.getBalance(token);
          if (get().token === token) set({ wallet });
        } catch (err) {
          if (isRateLimitError(err)) noteRateLimited(retryAfterSeconds(err));
          /* session may not be ready yet */
        }
      },

      refreshPositions: async () => {
        const { token } = get();
        if (!token || isRateLimited()) return;
        try {
          const { api } = await import('./api');
          if (get().markets.length === 0) {
            const markets = await api.getMarkets();
            set({ markets });
          }
          const positions = await api.getPositions(token);
          if (get().token === token) set({ positions });
        } catch (err) {
          if (isRateLimitError(err)) noteRateLimited(retryAfterSeconds(err));
          /* session may not be ready yet */
        }
      },

      refreshFills: async () => {
        const { token } = get();
        if (!token || isRateLimited()) return;
        try {
          const { api } = await import('./api');
          const fills = await api.getFills(token);
          if (get().token !== token) return;
          set({ recentFills: fills });
          if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('perpsx:fills'));
          // Catches fills that happened while no tab was open to see them live.
          const markets = get().markets;
          trackFills(token, fills, (f) => markets.find((m) => m.id === f.marketId)?.symbol ?? f.marketId);
        } catch (err) {
          if (isRateLimitError(err)) noteRateLimited(retryAfterSeconds(err));
          /* session may not be ready yet */
        }
      },

      selectMarket: async (market) => {
        // Selecting the market already on screen must not refetch. Callers are
        // effects that can re-run on unrelated state changes, and each refetch
        // costs an order book plus a trades request — which is how this turned
        // into sustained 429s.
        const already = get().selectedMarket?.id === market.id;
        set({ selectedMarket: market });
        if (already) return;
        await get().refreshMarketDepth(market.id);
      },

      refreshMarketDepth: async (marketId) => {
        const { selectedMarket } = get();
        if (selectedMarket?.id !== marketId || isRateLimited()) return;
        try {
          const { api } = await import('./api');
          const [orderBook, trades] = await Promise.all([
            api.getOrderBook(marketId),
            api.getTrades(marketId),
          ]);
          if (get().selectedMarket?.id === marketId) {
            const prev = get().orderBook;
            if (prev && orderBook.sequence <= prev.sequence) return;
            set({ orderBook, recentTrades: trades, bookUpdatedAt: Date.now() });
          }
        } catch (err) {
          if (isRateLimitError(err)) noteRateLimited(retryAfterSeconds(err));
          /* keep last snapshot on transient errors */
        }
      },

      updateMarket: (market) => set((s) => {
        const idx = s.markets.findIndex((m) => m.id === market.id);
        if (idx === -1) {
          return {
            markets: [...s.markets, market],
            selectedMarket: s.selectedMarket,
          };
        }
        const prev = s.markets[idx]!;
        if (
          prev.markPrice === market.markPrice
          && prev.indexPrice === market.indexPrice
          && prev.perpPrice === market.perpPrice
          && prev.openInterest === market.openInterest
          &&           prev.fundingRate === market.fundingRate
          && prev.change24h === market.change24h
          && prev.volume24h === market.volume24h
          && prev.nextFundingTime === market.nextFundingTime
        ) {
          return s;
        }
        const markets = s.markets.slice();
        markets[idx] = market;
        return {
          markets,
          selectedMarket: s.selectedMarket?.id === market.id ? market : s.selectedMarket,
        };
      }),

      mergeMarkets: (incoming) => set((s) => {
        if (incoming.length === 0) return s;
        if (s.markets.length === 0) {
          return { markets: incoming, selectedMarket: s.selectedMarket };
        }
        const byId = new Map(s.markets.map((m) => [m.id, m]));
        let changed = false;
        for (const m of incoming) {
          const prev = byId.get(m.id);
          if (!prev) {
            byId.set(m.id, m);
            changed = true;
            continue;
          }
          if (
            prev.markPrice === m.markPrice
            && prev.indexPrice === m.indexPrice
            && prev.perpPrice === m.perpPrice
            && prev.openInterest === m.openInterest
            && prev.fundingRate === m.fundingRate
            && prev.change24h === m.change24h
            && prev.volume24h === m.volume24h
            && prev.nextFundingTime === m.nextFundingTime
          ) {
            continue;
          }
          byId.set(m.id, m);
          changed = true;
        }
        if (!changed) return s;
        const markets = s.markets.map((m) => byId.get(m.id) ?? m);
        for (const m of incoming) {
          if (!s.markets.some((x) => x.id === m.id)) markets.push(m);
        }
        const selected = s.selectedMarket
          ? byId.get(s.selectedMarket.id) ?? s.selectedMarket
          : s.selectedMarket;
        return { markets, selectedMarket: selected };
      }),

      setMarkets: (markets) => set({ markets }),

      setOrderBook: (book) => set({ orderBook: book, bookUpdatedAt: Date.now() }),
      setDepthFeedLive: (live) => set({ depthFeedLive: live }),

      addPendingOrder: (order) => set((s) => ({
        pendingOrders: [
          order,
          ...s.pendingOrders.filter((o) => o.clientOrderId !== order.clientOrderId),
        ],
      })),

      reconcilePendingOrder: (clientOrderId) => set((s) => ({
        pendingOrders: s.pendingOrders.filter((o) => o.clientOrderId !== clientOrderId),
      })),

      removePendingOrder: (clientOrderId) => set((s) => ({
        pendingOrders: s.pendingOrders.filter((o) => o.clientOrderId !== clientOrderId),
      })),

      addTrade: (trade) => set((s) => ({ recentTrades: [trade, ...s.recentTrades].slice(0, 50) })),
      addFill: (fill) => set((s) => ({ recentFills: [fill, ...s.recentFills].slice(0, 50) })),
      updateOrder: (order) => set((s) => {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('perpsx:orders', { detail: order }));
        }
        if (!order.clientOrderId) return s;
        return {
          pendingOrders: s.pendingOrders.filter((o) => o.clientOrderId !== order.clientOrderId),
        };
      }),
    }),
    { name: 'polyperp', partialize: (s) => ({ token: s.token, user: s.user }),
      onRehydrateStorage: () => (state) => {
        state?.setHasHydrated();
      },
    },
  ),
);
