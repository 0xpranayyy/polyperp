'use client';

import { create } from 'zustand';
import { getAddress, type WalletClient } from 'viem';
import { polygon } from 'viem/chains';
import { createSiweMessage } from 'viem/siwe';
import type { Fill } from '@polyperp/shared';
import { getFeatureFlags } from '@/lib/feature-flags';

/** Mirrors the server's `RewardsProfile`; kept structural so client bundles never import server code. */
export interface RewardsProfile {
  address: string;
  referralCode: string;
  joinedAt: string;
  lifetimePoints: number;
  lifetimeVolumeUsd: number;
  tier: {
    tier: string;
    label: string;
    multiplier: number;
    next: { tier: string; label: string; minPoints: number } | null;
    progress: number;
    pointsToNext: number;
  };
  season: { id: string; start: number; end: number; points: number; rank: number | null; participants: number };
  lifetimeRank: number | null;
  streak: { current: number; best: number };
  stats: {
    fillCount: number; distinctMarkets: number; distinctAssetClasses: number; makerFills: number;
    lifetimeVolumeUsd: number; bestStreak: number; referrals: number;
  };
  achievements: {
    id: string; title: string; description: string; points: number; unlockedAt: string | null;
    value: number; target: number; progress: number;
  }[];
  quests: { id: string; title: string; points: number; target: number; value: number; complete: boolean }[];
  referrals: { count: number; points: number };
  recent: { kind: string; label: string | null; points: number; createdAt: string }[];
}

export interface LeaderboardRow {
  rank: number;
  address: string;
  points: number;
  tier: string;
}

export interface IngestResult {
  accepted: number;
  rejected: { tradeId: string; side: string; reason: string }[];
  deferred: { tradeId: string; side: string }[];
  awarded: number;
  newAchievements: { id: string; title: string; points: number }[];
  questsCompleted: { id: string; title: string; points: number }[];
  lifetimePoints: number;
  tier: { tier: string; label: string; multiplier: number };
}

export type RewardsReferralResult = 'applied' | 'invalid' | 'self' | 'none' | 'already_joined';

export class RewardsApiError extends Error {
  constructor(public code: string, public status: number) {
    super(code);
  }
}

export const rewardsEnabled = () => getFeatureFlags().rewards;
/** Fill syncing stays off until the server can verify that each fill belongs to the signed-in wallet. */
export const rewardsFillSyncEnabled = () => process.env.NEXT_PUBLIC_REWARDS_FILL_SYNC_ENABLED === 'true';

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/rewards/${path}`, {
    ...init,
    credentials: 'same-origin',
    headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new RewardsApiError(typeof body.error === 'string' ? body.error : 'request_failed', res.status);
  return body as T;
}

const REF_KEY = 'px_rw_ref';
const syncedKey = (address: string) => `px_rw_synced:${address.toLowerCase()}`;
const MAX_SYNCED_KEYS = 600;

function storageGet(key: string): string | null {
  try { return window.localStorage.getItem(key); } catch { return null; }
}
function storageSet(key: string, value: string | null): void {
  try {
    if (value == null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch { /* storage blocked — the feature still works, it just re-sends */ }
}

/** Remember a `?ref=CODE` from any landing URL until the visitor joins. */
export function captureReferral(search: string): void {
  const code = new URLSearchParams(search).get('ref')?.trim().toUpperCase();
  if (code && /^[A-HJ-NP-Z2-9]{7}$/.test(code) && !storageGet(REF_KEY)) storageSet(REF_KEY, code);
}

export const pendingReferral = () => storageGet(REF_KEY);
/** A referral applies once, to the first wallet that joins from this browser. */
export const clearReferral = () => storageSet(REF_KEY, null);
/** Rewards referral links only record Rewards attribution; they never grant beta access. */
export function rewardsReferralUrl(origin: string, code: string): string {
  return `${origin.replace(/\/+$/, '')}/?ref=${encodeURIComponent(code)}`;
}

/** Same shortening the server applies to public leaderboard addresses. */
export const shortAddress = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export const fillKey = (f: { tradeId: string; side: string }) => `${f.tradeId}:${f.side}`;

export function loadSyncedKeys(address: string): Set<string> {
  try {
    const raw = storageGet(syncedKey(address));
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}

export function saveSyncedKeys(address: string, keys: Set<string>): void {
  storageSet(syncedKey(address), JSON.stringify([...keys].slice(-MAX_SYNCED_KEYS)));
}

/** Store fill → the claim shape the ingest route accepts. */
export function fillToClaim(f: Fill) {
  return {
    tradeId: f.tradeId ?? f.id,
    instrumentId: Number(f.marketId),
    side: f.side,
    price: f.price,
    quantity: f.size,
    timestamp: Date.parse(f.timestamp),
    isMaker: f.isMaker,
    isLiquidation: f.isLiquidation ?? false,
    isSettlement: f.isSettlement ?? false,
  };
}

export const rewardsApi = {
  me: () => call<{ authenticated: boolean; address?: string; profile?: RewardsProfile | null }>('me'),
  leaderboard: (scope: 'season' | 'all') =>
    call<{ scope: string; season: string; rows: LeaderboardRow[] }>(`leaderboard?scope=${scope}`),
  join: (body: { referralCode?: string | null; tradingAccount?: string | null }) =>
    call<{ created: boolean; referralCode: string; referralResult: RewardsReferralResult }>('join', { method: 'POST', body: JSON.stringify(body) }),
  postFills: (fills: ReturnType<typeof fillToClaim>[]) =>
    call<IngestResult>('fills', { method: 'POST', body: JSON.stringify({ fills }) }),
  leave: () => call<{ ok: true }>('me', { method: 'DELETE' }),
  signOut: () => call<{ ok: true }>('session', { method: 'DELETE' }),

  /** Sign-In With Ethereum. One wallet signature; no transaction, no gas. */
  async signIn(walletClient: WalletClient, address: string) {
    const { nonce } = await call<{ nonce: string }>('nonce');
    const message = createSiweMessage({
      domain: window.location.host,
      address: getAddress(address),
      statement: 'Sign in to PerpsX Rewards. This does not send a transaction or cost gas.',
      uri: window.location.origin,
      version: '1',
      chainId: polygon.id,
      nonce,
      issuedAt: new Date(),
    });
    const signature = await walletClient.signMessage({ account: getAddress(address), message });
    return call<{ address: string; joined: boolean }>('session', {
      method: 'POST',
      body: JSON.stringify({ message, signature }),
    });
  },
};

export type RewardsStatus = 'disabled' | 'unknown' | 'loading' | 'anonymous' | 'unjoined' | 'joined' | 'error';

interface RewardsState {
  status: RewardsStatus;
  /** Address of the rewards session cookie, not necessarily the connected wallet. */
  address: string | null;
  profile: RewardsProfile | null;
  fetchedAt: number;
  refresh: (opts?: { force?: boolean }) => Promise<void>;
  setProfile: (profile: RewardsProfile | null) => void;
  reset: () => void;
}

let inflight: Promise<void> | null = null;
const STALE_MS = 30_000;

export const useRewardsStore = create<RewardsState>((set, get) => ({
  status: 'unknown',
  address: null,
  profile: null,
  fetchedAt: 0,
  refresh: async ({ force = false } = {}) => {
    if (!rewardsEnabled()) {
      set({ status: 'disabled' });
      return;
    }
    if (!force && Date.now() - get().fetchedAt < STALE_MS && get().status !== 'unknown') return;
    if (inflight) return inflight;
    if (get().status === 'unknown') set({ status: 'loading' });
    inflight = (async () => {
      try {
        const me = await rewardsApi.me();
        if (!me.authenticated) set({ status: 'anonymous', address: null, profile: null, fetchedAt: Date.now() });
        else if (!me.profile) set({ status: 'unjoined', address: me.address ?? null, profile: null, fetchedAt: Date.now() });
        else set({ status: 'joined', address: me.address ?? null, profile: me.profile, fetchedAt: Date.now() });
      } catch (err) {
        // 404 means the server has rewards switched off even though the client flag is on.
        set({ status: err instanceof RewardsApiError && err.status === 404 ? 'disabled' : 'error', fetchedAt: Date.now() });
      } finally {
        inflight = null;
      }
    })();
    return inflight;
  },
  setProfile: (profile) => set({ profile, status: profile ? 'joined' : get().status, fetchedAt: Date.now() }),
  reset: () => set({ status: 'anonymous', address: null, profile: null, fetchedAt: Date.now() }),
}));
