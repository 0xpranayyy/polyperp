'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, Copy } from 'lucide-react';
import { Button, Input } from '@/components/ui';
import { pushToast } from '@/lib/toast-store';
import { MIN_DEPOSIT_PUSD } from '@/lib/polymarket/funding';
import {
  fromBaseUnits,
  PUSD_DECIMALS,
  revalidateAsset,
  toBaseUnits,
  type BridgeAsset,
  type BridgeChain,
} from '@/lib/bridge/assets';
import type { BridgeQuote } from '@/lib/bridge/client';
import { evmChainFor, preflightTransfer, readSourceBalances, sendFromConnectedWallet, type ConnectedEvmWallet } from '@/lib/bridge/evm';
import { quoteDeposit, sendConnectedDeposit, startQrDeposit, type FundingDeps } from '@/lib/bridge/flows';
import type { DepositOp } from '@/lib/bridge/ops';
import { QrCode } from './qr-code';
import { SearchSelect, type SelectItem } from './search-select';

const shortAddr = (a: string) => (a.length > 16 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a);

function chainItems(chains: BridgeChain[], mode: 'address' | 'connected'): SelectItem[] {
  return chains.map((c) => ({
    id: c.chainId,
    label: c.chainName,
    keywords: c.chainId,
    disabledReason: !c.family
      ? 'Not available: the bridge documents no address type for this network'
      : mode === 'connected' && (c.family !== 'evm' || !evmChainFor(c.chainId))
        ? `Use "Another wallet or exchange" for ${c.chainName}`
        : undefined,
  }));
}

function tokenItems(chain: BridgeChain | undefined): SelectItem[] {
  if (!chain) return [];
  const counts = new Map<string, number>();
  chain.assets.forEach((a) => counts.set(a.symbol, (counts.get(a.symbol) ?? 0) + 1));
  return chain.assets.map((a) => ({
    id: a.key,
    label: a.symbol,
    // Same symbol twice on one chain: show the contract to tell them apart.
    sub: (counts.get(a.symbol) ?? 0) > 1 ? shortAddr(a.address) : a.name && a.name !== a.symbol ? a.name : undefined,
    keywords: `${a.name} ${a.address}`,
  }));
}

function TwoStages() {
  return (
    <ol className="mt-4 grid grid-cols-3 gap-2 text-[11.5px] text-text-muted">
      <li className="rounded-[10px] border border-white/[0.07] px-2.5 py-2"><span className="text-white/85">1. You send</span><br />the selected token</li>
      <li className="rounded-[10px] border border-white/[0.07] px-2.5 py-2"><span className="text-white/85">2. Bridge</span><br />converts it to pUSD in your Polymarket wallet</li>
      <li className="rounded-[10px] border border-white/[0.07] px-2.5 py-2"><span className="text-white/85">3. You move</span><br />pUSD to Perps (min {MIN_DEPOSIT_PUSD})</li>
    </ol>
  );
}

export function BridgeDeposit({
  mode, chains, assetsRevalidate, polymarketWallet, deps, evmWallet, existing, preferredChainId, preferredAssetSymbol,
}: {
  mode: 'address' | 'connected';
  chains: BridgeChain[];
  assetsRevalidate: () => Promise<BridgeAsset[] | null>;
  polymarketWallet: string;
  deps: FundingDeps;
  evmWallet: ConnectedEvmWallet | null;
  existing: DepositOp[];
  preferredChainId?: string;
  preferredAssetSymbol?: string;
}) {
  const usable = useCallback((c: BridgeChain) => !!c.family && (mode === 'address' || (c.family === 'evm' && !!evmChainFor(c.chainId))), [mode]);
  const [chainId, setChainId] = useState<string | null>(() => chains.find((c) => c.chainId === preferredChainId && usable(c))?.chainId ?? chains.find((c) => c.chainId === '8453' && usable(c))?.chainId ?? chains.find(usable)?.chainId ?? null);
  const chain = chains.find((c) => c.chainId === chainId);
  const [assetKey, setAssetKey] = useState<string | null>(null);
  useEffect(() => {
    if (!chains.length) return;
    if (!chain || !usable(chain)) {
      const preferred = chains.find((c) => c.chainId === preferredChainId && usable(c));
      const fallback = chains.find((c) => c.chainId === '8453' && usable(c)) ?? chains.find(usable);
      setChainId((preferred ?? fallback)?.chainId ?? null);
    }
  }, [chains, chain, preferredChainId, usable]);
  useEffect(() => {
    if (!chain) return;
    if (!chain.assets.some((a) => a.key === assetKey)) {
      setAssetKey((chain.assets.find((a) => a.symbol === preferredAssetSymbol)
        ?? chain.assets.find((a) => a.symbol === 'USDC')
        ?? chain.assets[0])?.key ?? null);
    }
  }, [chain, assetKey, preferredAssetSymbol]);
  const asset = chain?.assets.find((a) => a.key === assetKey) ?? null;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // ----- QR -----
  const addressOp = mode === 'address' && asset ? existing.find((o) => o.method === 'qr' && o.source.chainId === asset.chainId && o.source.address === asset.address && o.stage === 'awaiting-funds') : undefined;
  const [copied, setCopied] = useState(false);

  const showAddress = async () => {
    if (!asset || !chain?.family) return;
    setBusy(true); setError(null);
    try {
      const fresh = await assetsRevalidate();
      if (fresh && !revalidateAsset(fresh, asset.key)) throw new Error(`${asset.symbol} on ${asset.chainName} is no longer supported by the bridge.`);
      await startQrDeposit(deps, { polymarketWallet, asset, family: chain.family });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create a deposit address');
    } finally { setBusy(false); }
  };

  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(true); window.setTimeout(() => setCopied(false), 1500); }
    catch { pushToast('Copy failed. Select the address and copy it manually.', 'error'); }
  };

  // ----- Connected wallet -----
  const [amount, setAmount] = useState('');
  const [quote, setQuote] = useState<BridgeQuote | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [balance, setBalance] = useState<bigint | null>(null);
  const [balanceLoading, setBalanceLoading] = useState(false);
  const [balanceFailed, setBalanceFailed] = useState(false);
  let parsedAmountBase: bigint | null = null;
  if (asset) {
    try { parsedAmountBase = toBaseUnits(amount, asset.decimals); } catch { /* incomplete amount input */ }
  }
  const amountWithinBalance = balance != null && parsedAmountBase != null && parsedAmountBase > BigInt(0) && parsedAmountBase <= balance;
  const refreshSourceBalance = useCallback(async () => {
    if (!asset || !evmWallet || mode !== 'connected') return;
    setBalanceLoading(true);
    setBalanceFailed(false);
    try {
      const balances = await readSourceBalances(asset, evmWallet.address);
      setBalance(balances.token);
    } catch {
      setBalance(null);
      setBalanceFailed(true);
    } finally {
      setBalanceLoading(false);
    }
  }, [asset, evmWallet, mode]);
  useEffect(() => {
    setQuote(null); setBalance(null);
    if (mode !== 'connected' || !asset || !evmWallet) return;
    let cancelled = false;
    setBalanceLoading(true); setBalanceFailed(false);
    readSourceBalances(asset, evmWallet.address).then((b) => { if (!cancelled) setBalance(b.token); }).catch(() => { if (!cancelled) { setBalance(null); setBalanceFailed(true); } }).finally(() => { if (!cancelled) setBalanceLoading(false); });
    return () => { cancelled = true; };
  }, [mode, asset, evmWallet]);
  useEffect(() => {
    if (mode !== 'connected' || !asset || !(Number(amount) > 0)) { setQuote(null); return; }
    let cancelled = false;
    const t = window.setTimeout(async () => {
      setQuoting(true); setError(null);
      try {
        const r = await quoteDeposit(deps, { polymarketWallet, asset, amount });
        if (!cancelled) setQuote(r.quote);
      } catch (e) {
        if (!cancelled) { setQuote(null); setError(e instanceof Error ? e.message : 'Could not get a quote'); }
      } finally { if (!cancelled) setQuoting(false); }
    }, 600);
    return () => { cancelled = true; window.clearTimeout(t); };
  }, [mode, asset, amount, deps, polymarketWallet]);

  const send = async () => {
    if (!asset || !evmWallet) return;
    setBusy(true); setError(null);
    try {
      const fresh = await assetsRevalidate();
      if (fresh && !revalidateAsset(fresh, asset.key)) throw new Error(`${asset.symbol} on ${asset.chainName} is no longer supported by the bridge.`);
      const { amountBase } = await quoteDeposit(deps, { polymarketWallet, asset, amount });
      await sendConnectedDeposit(deps, {
        polymarketWallet, asset, amountBase,
        preflight: (to) => preflightTransfer(asset, evmWallet.address, to, amountBase),
        send: (to) => sendFromConnectedWallet(evmWallet, asset, to, amountBase),
      });
      pushToast('Transfer submitted. The bridge will convert it to pUSD in your Polymarket wallet; confirm the Perps deposit after receipt.', 'success');
      setAmount('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Transfer failed');
    } finally { setBusy(false); }
  };

  const items = useMemo(() => chainItems(chains, mode), [chains, mode]);
  const tokens = useMemo(() => tokenItems(chain), [chain]);
  const display = addressOp?.bridgeAddress ?? null;

  if (mode === 'connected' && !evmWallet) {
    return <p className="rounded-[var(--radius-control)] border border-white/[0.08] px-4 py-3 text-sm text-text-muted">Your connected EVM wallet is unavailable. Choose Transfer Crypto to receive a deposit address for another wallet or exchange.</p>;
  }

  return (
    <div>
      {mode === 'connected' && evmWallet && (
        <div className="mb-4 grid gap-2 rounded-[var(--radius-control)] border border-white/[0.07] bg-white/[0.02] p-3 text-xs sm:grid-cols-2">
          <p className="text-text-muted">From connected wallet <span className="ml-1 font-mono text-white">{shortAddr(evmWallet.address)}</span></p>
          <p className="text-text-muted sm:text-right">pUSD arrives in Polymarket wallet <span className="ml-1 font-mono text-white">{shortAddr(polymarketWallet)}</span></p>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        <SearchSelect label="Network" items={items} value={chainId} onChange={(id) => { setChainId(id); setError(null); }} searchPlaceholder="Search networks" />
        <SearchSelect label="Token" items={tokens} value={assetKey} onChange={(id) => { setAssetKey(id); setError(null); }} searchPlaceholder="Search tokens" disabled={!chain} />
      </div>
      {asset && (
        <p className="mt-2 flex justify-between text-xs text-text-dim">
          <span>Bridge minimum ${asset.minUsd}</span>
          <span>{asset.decimals} decimals</span>
        </p>
      )}

      {mode === 'address' && asset && chain?.family && (
        display ? (
          <div className="mt-5">
            <div className="grid gap-4 rounded-[14px] border border-white/[0.08] bg-black/30 p-4 sm:grid-cols-[144px_minmax(0,1fr)] sm:items-center">
              <QrCode value={display} size={144} label={`QR code for Polymarket bridge deposit address on ${chain.chainName}`} />
              <div className="min-w-0">
                <p className="text-xs text-text-muted">Polymarket bridge address · {chain.chainName}</p>
                <p data-testid="deposit-address" className="mt-1.5 break-all font-mono text-[13px] leading-relaxed text-white">{display}</p>
                <Button size="sm" variant="secondary" className="mt-3" onClick={() => void copy(display)} aria-label="Copy deposit address">
                  {copied ? <><Check aria-hidden="true" size={14} />Copied</> : <><Copy aria-hidden="true" size={14} />Copy address</>}
                </Button>
                <p className="mt-3 flex items-start gap-2 text-xs text-amber-200/90">
                  <AlertTriangle aria-hidden="true" size={13} className="mt-0.5 shrink-0" />
                  Send only {asset.symbol} on {chain.chainName}, at least ${asset.minUsd} worth. Unsupported assets or networks may be lost.
                </p>
              </div>
            </div>
            <TwoStages />
          </div>
        ) : (
          <>
            <TwoStages />
            <Button className="mt-5 w-full" size="lg" loading={busy} onClick={() => void showAddress()}>Show deposit address</Button>
          </>
        )
      )}

      {mode === 'connected' && asset && (
        <div className="mt-4">
          <Input label="Amount" type="number" inputMode="decimal" suffix={asset.symbol} value={amount} onChange={(e) => setAmount(e.target.value)}
            hint={balanceLoading ? 'Checking wallet balance…' : balance != null ? `Wallet balance: ${fromBaseUnits(balance, asset.decimals)} ${asset.symbol}` : balanceFailed ? 'Wallet balance unavailable; refresh before sending.' : undefined} />
          <button type="button" disabled={balanceLoading} onClick={() => void refreshSourceBalance()} className="mt-2 text-xs text-text-muted underline underline-offset-2 hover:text-white disabled:opacity-50">{balanceLoading ? 'Refreshing balance…' : 'Refresh wallet balance'}</button>
          {balance != null && parsedAmountBase != null && parsedAmountBase > balance && <p role="status" className="mt-2 text-xs text-amber-200/90">The amount exceeds this wallet’s available {asset.symbol} balance.</p>}
          <dl className="mt-4 space-y-2 rounded-[var(--radius-control)] border border-white/[0.06] bg-white/[0.02] p-3.5 text-xs">
            <div className="flex justify-between"><dt className="text-text-muted">Estimated pUSD in your Polymarket wallet</dt>
              <dd className="tabular-nums">{quoting ? '…' : quote?.estToTokenBaseUnit ? fromBaseUnits(quote.estToTokenBaseUnit, PUSD_DECIMALS) : '—'}</dd></div>
            <div className="flex justify-between"><dt className="text-text-muted">Network fee (est.)</dt><dd className="tabular-nums">{quote?.fees.gasUsd != null ? `$${quote.fees.gasUsd.toFixed(4)}` : '—'}</dd></div>
            <div className="flex justify-between"><dt className="text-text-muted">{quote?.fees.appFeeLabel ?? 'Bridge fee'}</dt><dd className="tabular-nums">{quote?.fees.appFeeUsd != null ? `$${quote.fees.appFeeUsd.toFixed(2)}` : '—'}</dd></div>
            <div className="flex justify-between"><dt className="text-text-muted">Price impact</dt><dd className="tabular-nums">{quote?.fees.totalImpactUsd != null ? `$${quote.fees.totalImpactUsd.toFixed(4)}` : '—'}</dd></div>
            <div className="flex justify-between"><dt className="text-text-muted">Estimated time</dt><dd className="tabular-nums">{quote?.estCheckoutTimeMs != null ? `${Math.max(1, Math.round(quote.estCheckoutTimeMs / 1000))}s` : '—'}</dd></div>
          </dl>
          <TwoStages />
          <Button className="mt-5 w-full" size="lg" loading={busy} disabled={!quote || busy || balanceLoading || balanceFailed || !amountWithinBalance} onClick={() => void send()}>
            Send {amount || ''} {asset.symbol} from your wallet
          </Button>
          <p className="mt-2 text-center text-xs text-text-dim">Your wallet switches to {asset.chainName} to send, then back to Polygon.</p>
        </div>
      )}

      {error && <p role="alert" className="mt-3 text-sm text-red">{error}</p>}
    </div>
  );
}
