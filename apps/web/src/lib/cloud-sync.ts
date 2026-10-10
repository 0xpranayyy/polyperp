'use client';

import { create } from 'zustand';
import { getAddress, type WalletClient } from 'viem';
import { createSiweMessage } from 'viem/siwe';

/**
 * Cross-device sync of chart drawings, price alerts and indicator choices.
 *
 * The data lives in localStorage as before; this mirrors it to the server for
 * the signed-in wallet (the same PerpsX sign-in as Rewards). Each key is synced
 * whole, last write wins by timestamp. Writers announce changes with
 * `notifyPrefsChanged(key)`; when remote data is applied, `px:prefs-applied`
 * fires so open views reload.
 */
export type SyncKey = 'drawings' | 'alerts' | 'indicators' | 'journal';
const KEYS: SyncKey[] = ['drawings', 'alerts', 'indicators', 'journal'];
const META_KEY = 'px_sync_meta';
const DRAW_PREFIX = 'px_chart_drawings:';
const ALERTS_KEY = 'perpsx:price-alerts:v1';
const IND_KEY = 'px_chart_indicators';
const JOURNAL_KEY = 'px_journal';

function ls(): Storage | null { try { return typeof window === 'undefined' ? null : window.localStorage; } catch { return null; } }
function readMeta(): Partial<Record<SyncKey, number>> {
  try { return JSON.parse(ls()?.getItem(META_KEY) ?? '{}'); } catch { return {}; }
}
function writeMeta(m: Partial<Record<SyncKey, number>>) { try { ls()?.setItem(META_KEY, JSON.stringify(m)); } catch { /* unavailable */ } }
const parse = (raw: string | null | undefined, fallback: unknown) => { try { return raw ? JSON.parse(raw) : fallback; } catch { return fallback; } };

/** Current local value for a key. */
export function collectLocal(key: SyncKey): unknown {
  const s = ls();
  if (!s) return null;
  if (key === 'alerts') return parse(s.getItem(ALERTS_KEY), []);
  if (key === 'indicators') return parse(s.getItem(IND_KEY), []);
  if (key === 'journal') return parse(s.getItem(JOURNAL_KEY), {});
  const out: Record<string, unknown> = {};
  for (let i = 0; i < s.length; i++) {
    const k = s.key(i);
    if (k?.startsWith(DRAW_PREFIX)) {
      const v = parse(s.getItem(k), []);
      if (Array.isArray(v) && v.length) out[k.slice(DRAW_PREFIX.length)] = v;
    }
  }
  return out;
}

/** Replace local data for a key with the synced value. */
export function applyLocal(key: SyncKey, value: unknown): void {
  const s = ls();
  if (!s) return;
  if (key === 'alerts') s.setItem(ALERTS_KEY, JSON.stringify(Array.isArray(value) ? value : []));
  else if (key === 'indicators') s.setItem(IND_KEY, JSON.stringify(Array.isArray(value) ? value : []));
  else if (key === 'journal') s.setItem(JOURNAL_KEY, JSON.stringify(value && typeof value === 'object' && !Array.isArray(value) ? value : {}));
  else {
    const map = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
    const existing: string[] = [];
    for (let i = 0; i < s.length; i++) { const k = s.key(i); if (k?.startsWith(DRAW_PREFIX)) existing.push(k); }
    for (const k of existing) if (!(k.slice(DRAW_PREFIX.length) in map)) s.removeItem(k);
    for (const [sym, list] of Object.entries(map)) s.setItem(DRAW_PREFIX + sym, JSON.stringify(list));
  }
  window.dispatchEvent(new CustomEvent('px:prefs-applied', { detail: { key } }));
}

/** Called by writers after they change a synced value locally. */
export function notifyPrefsChanged(key: SyncKey): void {
  if (typeof window === 'undefined') return;
  writeMeta({ ...readMeta(), [key]: Date.now() });
  window.dispatchEvent(new CustomEvent('px:prefs-changed', { detail: { key } }));
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/sync${path}`, { ...init, credentials: 'same-origin', headers: init?.body ? { 'Content-Type': 'application/json' } : undefined });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(typeof body.error === 'string' ? body.error : `HTTP ${res.status}`), { status: res.status });
  return body as T;
}

type Remote = Partial<Record<SyncKey, { value: unknown; updatedAt: number }>>;

interface SyncState {
  status: 'unknown' | 'unavailable' | 'signed-out' | 'on' | 'error';
  address: string | null;
  lastSyncedAt: number | null;
  error: string | null;
  init(): Promise<void>;
  syncNow(): Promise<void>;
  push(key: SyncKey): Promise<void>;
  signIn(walletClient: WalletClient, address: string): Promise<void>;
  signOut(): Promise<void>;
  deleteRemote(): Promise<void>;
}

/** Merge rule per key: the newer side wins; local-only data is uploaded. */
export function plan(local: Partial<Record<SyncKey, number>>, remote: Remote): { pull: SyncKey[]; push: SyncKey[] } {
  const pull: SyncKey[] = [];
  const push: SyncKey[] = [];
  for (const k of KEYS) {
    const l = local[k] ?? 0;
    const r = remote[k]?.updatedAt ?? 0;
    if (r > l) pull.push(k);
    else if (l > r) push.push(k);
  }
  return { pull, push };
}

export const useCloudSync = create<SyncState>((set, get) => ({
  status: 'unknown',
  address: null,
  lastSyncedAt: null,
  error: null,

  async init() {
    try {
      const r = await call<{ address: string | null; prefs?: Remote }>('');
      if (!r.address) { set({ status: 'signed-out', address: null }); return; }
      set({ status: 'on', address: r.address, error: null });
      await reconcile(r.prefs ?? {});
    } catch (e) {
      const status = (e as { status?: number }).status;
      set(status === 404 ? { status: 'unavailable' } : { status: 'error', error: (e as Error).message });
    }
  },

  async syncNow() {
    if (get().status !== 'on') return get().init();
    try {
      const r = await call<{ address: string | null; prefs?: Remote }>('');
      if (!r.address) { set({ status: 'signed-out', address: null }); return; }
      await reconcile(r.prefs ?? {});
    } catch (e) { set({ status: 'error', error: (e as Error).message }); }
  },

  async push(key) {
    if (get().status !== 'on') return;
    const updatedAt = readMeta()[key] ?? Date.now();
    try {
      const stored = await call<{ updatedAt: number; value: unknown }>('', { method: 'PUT', body: JSON.stringify({ key, value: collectLocal(key), updatedAt }) });
      // Another device wrote something newer in the meantime: take it.
      if (stored.updatedAt > updatedAt) { applyLocal(key, stored.value); writeMeta({ ...readMeta(), [key]: stored.updatedAt }); }
      set({ lastSyncedAt: Date.now(), error: null });
    } catch (e) { set({ error: (e as Error).message }); }
  },

  async signIn(walletClient, address) {
    const { nonce } = await call<{ nonce: string }>('/nonce');
    const message = createSiweMessage({
      domain: window.location.host,
      address: getAddress(address),
      statement: 'Sign in to PerpsX to sync your chart drawings, alerts and indicators. This does not send a transaction or cost gas.',
      uri: window.location.origin,
      version: '1',
      chainId: 137,
      nonce,
      issuedAt: new Date(),
    });
    const signature = await walletClient.signMessage({ account: getAddress(address), message });
    await call('/session', { method: 'POST', body: JSON.stringify({ message, signature }) });
    await get().init();
  },

  async signOut() {
    await call('/session', { method: 'DELETE' }).catch(() => undefined);
    set({ status: 'signed-out', address: null, lastSyncedAt: null });
  },

  async deleteRemote() {
    await call('', { method: 'DELETE' });
    writeMeta({});
    await get().init();
  },
}));

async function reconcile(remote: Remote) {
  const meta = readMeta();
  const { pull, push } = plan(meta, remote);
  // Keys never touched on this device but present locally (data from before
  // sync existed) count as local writes so they are not lost.
  for (const k of KEYS) {
    if (meta[k] == null && remote[k] == null) {
      const v = collectLocal(k);
      const empty = v == null || (Array.isArray(v) ? v.length === 0 : Object.keys(v as object).length === 0);
      if (!empty) { meta[k] = Date.now(); push.push(k); }
    }
  }
  for (const k of pull) { applyLocal(k, remote[k]!.value); meta[k] = remote[k]!.updatedAt; }
  writeMeta(meta);
  for (const k of push) await useCloudSync.getState().push(k);
  useCloudSync.setState({ lastSyncedAt: Date.now() });
}
