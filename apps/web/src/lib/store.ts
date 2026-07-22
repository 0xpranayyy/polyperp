'use client';

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Market, Position, Wallet, OrderBook, Trade, Fill, Order, UserProfile } from '@polyperp/shared';
import { api } from './api';

interface AppState {
  token: string | null;
  user: UserProfile | null;
  wallet: Wallet | null;
  markets: Market[];
  positions: Position[];
  selectedMarket: Market | null;
  orderBook: OrderBook | null;
  recentTrades: Trade[];
  recentFills: Fill[];
  commandOpen: boolean;
  setCommandOpen: (open: boolean) => void;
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
  updateMarket: (market: Market) => void;
  setOrderBook: (book: OrderBook) => void;
  addTrade: (trade: Trade) => void;
  addFill: (fill: Fill) => void;
  updateOrder: (order: Order) => void;
}

export const useStore = create<AppState>()(
  persist(
    (set, get) => ({
      token: null,
      user: null,
      wallet: null,
      markets: [],
      positions: [],
      selectedMarket: null,
      orderBook: null,
      recentTrades: [],
      recentFills: [],
      commandOpen: false,
      setCommandOpen: (open) => set({ commandOpen: open }),

      signup: async (email, password, displayName) => {
        const { user, token } = await api.signup({ email, password, displayName });
        set({ token, user });
        await get().refreshWallet();
      },

      login: async (email, password) => {
        const { user, token } = await api.login({ email, password });
        set({ token, user });
        await get().refreshWallet();
        await get().refreshPositions();
      },

      loginWithWallet: async (result) => {
        set({ token: result.token, user: result.user });
        await get().refreshWallet();
        await get().refreshPositions();
      },

      logout: () => {
        void import('@/lib/polymarket/session').then(({ closePolymarketSession, setStoredCredentials }) => {
          void closePolymarketSession();
          setStoredCredentials(null);
        });
        set({ token: null, user: null, wallet: null, positions: [], recentFills: [] });
      },

      refreshUser: async () => {
        const { token } = get();
        if (!token) return;
        const user = await api.getMe(token);
        set({ user });
      },

      refreshMarkets: async () => {
        const markets = await api.getMarkets();
        set({ markets });
      },

      refreshWallet: async () => {
        const { token } = get();
        if (!token) return;
        const wallet = await api.getBalance(token);
        set({ wallet });
      },

      refreshPositions: async () => {
        const { token } = get();
        if (!token) return;
        const positions = await api.getPositions(token);
        set({ positions });
      },

      refreshFills: async () => {
        const { token } = get();
        if (!token) return;
        const fills = await api.getFills(token);
        set({ recentFills: fills });
      },

      selectMarket: async (market) => {
        set({ selectedMarket: market });
        const [orderBook, trades] = await Promise.all([api.getOrderBook(market.id), api.getTrades(market.id)]);
        set({ orderBook, recentTrades: trades });
      },

      updateMarket: (market) => set((s) => ({
        markets: s.markets.map((m) => (m.id === market.id ? market : m)),
        selectedMarket: s.selectedMarket?.id === market.id ? market : s.selectedMarket,
      })),

      setOrderBook: (book) => set({ orderBook: book }),
      addTrade: (trade) => set((s) => ({ recentTrades: [trade, ...s.recentTrades].slice(0, 50) })),
      addFill: (fill) => set((s) => ({ recentFills: [fill, ...s.recentFills].slice(0, 50) })),
      updateOrder: () => {},
    }),
    { name: 'polyperp', partialize: (s) => ({ token: s.token, user: s.user }) },
  ),
);
