'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useWallets } from '@privy-io/react-auth';
import { useStore } from '@/lib/store';
import { api, fundingApi } from '@/lib/api';
import { fetchBuilderStatus } from '@/lib/polymarket/builder-auth';
import { onSessionMetaChange } from '@/lib/polymarket/session';
import { groupByChain, type BridgeAsset, type BridgeChain } from '@/lib/bridge/assets';
import {
  createDepositAddresses,
  createWithdrawalAddresses,
  getBridgeStatus,
  getQuote,
  getSupportedAssets,
} from '@/lib/bridge/client';
import { publicClientFor, readWalletPusd, verifyPusdReceipt, type ConnectedEvmWallet } from '@/lib/bridge/evm';
import { polygon } from 'viem/chains';
import { pollBridge, refreshPerpsDeposit, refreshPerpsWithdrawal, type FundingDeps } from '@/lib/bridge/flows';
import { deserialize, isFinished, opsForWallet, useFundingOps } from '@/lib/bridge/ops';
import { getSessionMeta, getFundingClientForActiveAccount } from '@/lib/polymarket/session';
import { walletSetupAvailable } from '@/lib/polymarket/funding-client';
import { preflightPolygonPusdTransfer } from '@/lib/bridge/evm';

/** Real implementations of everything the bridge flows touch. */
export function useFundingDeps(): FundingDeps {
  const token = useStore((s) => s.token);
  return useMemo<FundingDeps>(() => {
    const builder = () => fetchBuilderStatus().then((s) => s.builderCode).catch(() => null);
    const store = useFundingOps.getState;
    return {
      bridge: {
        createDepositAddresses: async (w) => createDepositAddresses(w, { builderCode: await builder() }),
        createWithdrawalAddresses: async (r) => {
          const meta = getSessionMeta();
          if (meta.walletType === '3' && await walletSetupAvailable()) {
            // Establish the signed funding session before asking the server to create a bound bridge address.
            await getFundingClientForActiveAccount();
            const res = await fetch('/api/funding/withdrawal-address', {
              method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ wallet: r.polymarketWallet, toChainId: r.toChainId, toTokenAddress: r.toTokenAddress, recipient: r.recipient, amount: r.amountBase.toString() }),
            });
            const body = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(body.error ?? 'Could not prepare the relayed withdrawal');
            return { addresses: body.addresses, sponsorshipGrant: body.grant as string };
          }
          return { addresses: await createWithdrawalAddresses(r, { builderCode: await builder() }), sponsorshipGrant: null };
        },
        getQuote: (r) => getQuote(r),
        getStatus: (a, options) => getBridgeStatus(a, options),
      },
      perps: {
        currentWallet: () => fundingApi.polymarketWallet(),
        deposit: async (expectedWallet, amount) => {
          const r = await api.deposit(token ?? '', amount, undefined, expectedWallet);
          return { settled: r.settled, transactionHash: r.transactionHash ?? null };
        },
        withdraw: async (amount, expectedWallet) => {
          const r = await api.withdraw(token ?? '', amount, undefined, expectedWallet);
          return { settled: r.settled, withdrawalId: r.withdrawalId };
        },
        depositStatus: (h) => fundingApi.depositStatus(h),
        withdrawalStatus: (id, since) => fundingApi.withdrawalStatus(id, since),
        findRecentDeposit: (a, s) => fundingApi.findRecentDeposit(a, s),
        findRecentWithdrawal: (a, s) => fundingApi.findRecentWithdrawal(a, s),
      },
      wallet: {
        readPusd: (w) => readWalletPusd(w),
        verifyBridgeReceipt: (hash, wallet, tokenAddress) => verifyPusdReceipt(hash, wallet, tokenAddress),
        withdrawalPreflight: async (amountBase) => {
          const meta = getSessionMeta();
          if (meta.walletType === '3' && await walletSetupAvailable()) {
            const client = await getFundingClientForActiveAccount();
            if (client) return { mode: 'relayed', walletType: 'deposit-wallet' };
          }
          if (meta.walletType === '0' && meta.accountWallet) {
            const estimate = await preflightPolygonPusdTransfer(meta.accountWallet, amountBase);
            return { mode: 'direct', walletType: 'eoa', ...estimate, sufficient: estimate.availablePol >= estimate.estimatedGas };
          }
          const walletType = meta.walletType === '1' ? 'proxy' : meta.walletType === '2' ? 'safe' : 'unknown';
          return { mode: 'unsupported', walletType, reason: 'PerpsX has no configured relayer credentials for this account type.' };
        },
        transferPusd: (to, amount, grant, expectedWallet) => fundingApi.transferPusd(to, amount, grant, expectedWallet),
      },
      ops: {
        get: (id) => store().ops.find((o) => o.id === id),
        all: () => store().ops,
        add: async (op) => {
          const res = await fetch('/api/funding/operations', {
            method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ operations: [op] }),
          });
          if (!res.ok) throw new Error('Could not save funding recovery history. No transaction was started. Retry after your account history reconnects.');
          store().add(op);
        },
        update: (id, patch) => store().update(id, patch),
        begin: async (id, name) => {
          if (!store().begin(id, name)) return false;
          const op = store().ops.find((row) => row.id === id);
          if (!op) return false;
          try {
            const res = await fetch('/api/funding/operations', {
              method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ operations: [op] }),
            });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return true;
          } catch {
            store().end(id, { needsCheck: false, error: null });
            return false;
          }
        },
        end: (id, patch) => store().end(id, patch),
      },
      now: () => Date.now(),
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    };
  }, [token]);
}

/** The Polymarket wallet this session funds, resolved by the secure client. */
export function usePolymarketWallet(): string | null {
  const [wallet, setWallet] = useState<string | null>(null);
  useEffect(() => {
    const read = () => setWallet(fundingApi.polymarketWallet());
    read();
    return onSessionMetaChange(read);
  }, []);
  return wallet;
}

/** Persisted operations for this wallet, with bridge and Perps polling while any are in flight. */
export function useFundingOperations(polymarketWallet: string | null, deps: FundingDeps) {
  const all = useFundingOps((s) => s.ops);
  const loaded = useFundingOps((s) => s.loaded);
  const persistenceAvailable = useFundingOps((s) => s.persistenceAvailable);
  const [cloudStatus, setCloudStatus] = useState<'loading' | 'on' | 'signed-out' | 'unavailable' | 'error'>('loading');
  const hydratedWallet = useRef<string | null>(null);
  useEffect(() => { if (!loaded) useFundingOps.getState().load(); }, [loaded]);
  const ops = useMemo(() => opsForWallet(all, polymarketWallet), [all, polymarketWallet]);
  const activeKey = ops.filter((o) => !isFinished(o) && o.stage !== 'failed' && !o.action).map((o) => `${o.id}:${o.stage}`).join(',');

  // Mirror the operation journal to the authenticated PerpsX account. Server
  // snapshots are only user-reported; restored in-flight operations must be
  // reconciled with Bridge/Perps before a follow-up action is enabled.
  useEffect(() => {
    if (!loaded || !polymarketWallet || hydratedWallet.current === polymarketWallet.toLowerCase()) return;
    let cancelled = false;
    const hydrate = async () => {
      setCloudStatus('loading');
      try {
        const response = await fetch('/api/funding/operations', { cache: 'no-store', credentials: 'same-origin' });
        if (response.status === 401) { if (!cancelled) setCloudStatus('signed-out'); return; }
        if (response.status === 404 || response.status === 503) { if (!cancelled) setCloudStatus('unavailable'); return; }
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const body = await response.json() as { operations?: { operation?: unknown; clientUpdatedAt?: number }[] };
        if (cancelled) return;
        const local = useFundingOps.getState().ops;
        for (const row of body.operations ?? []) {
          if (!row.operation || typeof row.clientUpdatedAt !== 'number') continue;
          const parsed = deserialize(JSON.stringify([row.operation]))[0];
          if (!parsed || parsed.polymarketWallet.toLowerCase() !== polymarketWallet.toLowerCase()) continue;
          const previous = local.find((op) => op.id === parsed.id);
          if (previous && previous.updatedAt >= row.clientUpdatedAt) continue;
          // Server snapshots are client-reported, including terminal stages.
          // Never display remote claims as settled until the provider confirms.
          parsed.needsCheck = true;
          parsed.error = { stage: parsed.action?.name ?? (parsed.kind === 'deposit' ? 'perps-deposit' : 'perps-withdraw'), message: 'Restored from your PerpsX funding history. Verify the provider status before continuing.', where: 'Provider confirmation required.' };
          parsed.action = null;
          useFundingOps.getState().add({ ...parsed, updatedAt: row.clientUpdatedAt });
        }
        hydratedWallet.current = polymarketWallet.toLowerCase();
        if (!cancelled) setCloudStatus('on');
      } catch {
        if (!cancelled) setCloudStatus('error');
      }
    };
    void hydrate();
    return () => { cancelled = true; };
  }, [loaded, polymarketWallet]);

  useEffect(() => {
    if (cloudStatus !== 'on' || !polymarketWallet || !ops.length) return;
    const timer = setTimeout(() => {
      void fetch('/api/funding/operations', {
        method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ operations: ops }),
      }).then((response) => {
        if (!response.ok) setCloudStatus(response.status === 401 ? 'signed-out' : 'error');
      }).catch(() => setCloudStatus('error'));
    }, 250);
    return () => clearTimeout(timer);
  }, [cloudStatus, ops, polymarketWallet]);

  useEffect(() => {
    if (!activeKey) return;
    let cancelled = false;
    let polling = false;
    const tick = async () => {
      if (polling || cancelled) return;
      polling = true;
      try {
      for (const op of opsForWallet(useFundingOps.getState().ops, polymarketWallet)) {
        if (cancelled || op.action || op.needsCheck) continue;
        try {
          if (op.kind === 'withdraw' && op.stage === 'perps-withdrawing') await refreshPerpsWithdrawal(deps, op.id);
          else if (op.kind === 'deposit' && op.stage === 'perps-pending') await refreshPerpsDeposit(deps, op.id);
          else await pollBridge(deps, op.id);
        } catch { /* transient: next tick */ }
      }
      } finally { polling = false; }
    };
    void tick();
    // Docs: poll /status every 10–30 seconds.
    const t = setInterval(() => void tick(), 15_000);
    return () => { cancelled = true; clearInterval(t); };
  }, [activeKey, deps, polymarketWallet]);

  return { ops, storageReady: loaded && persistenceAvailable, cloudStatus };
}

/** Bridge assets grouped by chain. `revalidate` fetches a fresh list before submission. */
export function useBridgeAssets() {
  const [assets, setAssets] = useState<BridgeAsset[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async (fresh = false) => {
    try {
      const list = await getSupportedAssets({ fresh });
      setAssets(list);
      setError(null);
      return list;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load supported assets');
      return null;
    }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const chains: BridgeChain[] = useMemo(() => (assets ? groupByChain(assets) : []), [assets]);
  return { assets, chains, error, reload: () => load(true), revalidate: () => load(true) };
}

/** pUSD in the Polymarket wallet (base units), read on Polygon. */
export function useWalletPusd(polymarketWallet: string | null, refreshKey: unknown) {
  const [value, setValue] = useState<bigint | null>(null);
  const [failed, setFailed] = useState(false);
  const [manualRefresh, setManualRefresh] = useState(0);
  const refresh = useCallback(() => setManualRefresh((n) => n + 1), []);
  useEffect(() => {
    setValue(null);
    setFailed(false);
    if (!polymarketWallet) return;
    let cancelled = false;
    readWalletPusd(polymarketWallet)
      .then((v) => { if (!cancelled) { setValue(v); setFailed(false); } })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [polymarketWallet, refreshKey, manualRefresh]);
  return { value, failed, refresh };
}

/**
 * The connected wallet as an EVM transfer adapter, when it is one. Privy only
 * connects EVM wallets in this app, so there is never a Solana, Bitcoin or
 * Tron signer: those chains are funded by QR / copied address.
 */
export function useConnectedEvmWallet(): ConnectedEvmWallet | null {
  const { wallets } = useWallets();
  const user = useStore((s) => s.user);
  const signer = user?.walletAddress?.toLowerCase();
  const w = wallets.find((x) => x.address.toLowerCase() === signer);
  return useMemo(() => {
    if (!w || !/^0x[0-9a-fA-F]{40}$/.test(w.address)) return null;
    return {
      address: w.address,
      chainId: w.chainId,
      switchChain: (id: number) => w.switchChain(id),
      getEthereumProvider: () => w.getEthereumProvider() as never,
    };
  }, [w]);
}

/** POL (Polygon gas) held by an address, in wei; read-only. */
export function usePolBalance(address: string | null, refreshKey: unknown) {
  const [value, setValue] = useState<bigint | null>(null);
  useEffect(() => {
    setValue(null);
    if (!address) return;
    let cancelled = false;
    publicClientFor(polygon).getBalance({ address: address as `0x${string}` })
      .then((v) => { if (!cancelled) setValue(v); })
      .catch(() => { /* unknown: show nothing */ });
    return () => { cancelled = true; };
  }, [address, refreshKey]);
  return value;
}
