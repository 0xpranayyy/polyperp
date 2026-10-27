'use client';

import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, Copy } from 'lucide-react';
import { Button, Input } from '@/components/ui';
import { pushToast } from '@/lib/toast-store';
import { MIN_DEPOSIT_PUSD } from '@/lib/polymarket/funding';
import {
  fromBaseUnits,
  isDirectPolymarketPusd,
  PUSD_DECIMALS,
  revalidateAsset,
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

function chainItems(chains: BridgeChain[], mode: 'qr' | 'connected'): SelectItem[] {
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

function TwoStages({ directPusd = false }: { directPusd?: boolean }) {
  if (directPusd) {
    return (
      <ol className="mt-4 grid grid-cols-2 gap-2 text-[11.5px] text-text-muted">
        <li className="rounded-[10px] border border-white/[0.07] px-2.5 py-2"><span className="text-white/85">1. Send pUSD</span><br />straight to your Polymarket wallet on Polygon</li>
        <li className="rounded-[10px] border border-white/[0.07] px-2.5 py-2"><span className="text-white/85">2. Deposit to Perps</span><br />from the Polymarket wallet tab after it arrives</li>
      </ol>
    );
  }
  return (
    <ol className="mt-4 grid grid-cols-3 gap-2 text-[11.5px] text-text-muted">
      <li className="rounded-[10px] border border-white/[0.07] px-2.5 py-2"><span className="text-white/85">1. You send</span><br />the selected token</li>
      <li className="rounded-[10px] border border-white/[0.07] px-2.5 py-2"><span className="text-white/85">2. Bridge</span><br />converts it to pUSD in your Polymarket wallet</li>
      <li className="rounded-[10px] border border-white/[0.07] px-2.5 py-2"><span className="text-white/85">3. You move</span><br />pUSD to Perps (min {MIN_DEPOSIT_PUSD})</li>
    </ol>
  );
}

export function BridgeDeposit({
  mode, chains, assetsRevalidate, polymarketWallet, deps, evmWallet, existing, refreshWalletPusd,
}: {
  mode: 'qr' | 'connected';
  chains: BridgeChain[];
  assetsRevalidate: () => Promise<BridgeAsset[] | null>;
  polymarketWallet: string;
  deps: FundingDeps;
  evmWallet: ConnectedEvmWallet | null;
  existing: DepositOp[];
  refreshWalletPusd: () => Promise<void>;
}) {
  const usable = (c: BridgeChain) => !!c.family && (mode === 'qr' || (c.family === 'evm' && !!evmChainFor(c.chainId)));
  const [chainId, setChainId] = useState<string | null>(() => chains.find((c) => c.chainId === '8453' && usable(c))?.chainId ?? chains.find(usable)?.chainId ?? null);
  const chain = chains.find((c) => c.chainId === chainId);
  const [assetKey, setAssetKey] = useState<string | null>(null);
  useEffect(() => {
    if (!chain) return;
    if (!chain.assets.some((a) => a.key === assetKey)) setAssetKey((chain.assets.find((a) => a.symbol === 'USDC') ?? chain.assets[0])?.key ?? null);
  }, [chain, assetKey]);
  const asset = chain?.assets.find((a) => a.key === assetKey) ?? null;
  const directPusd = mode === 'qr' && asset != null && isDirectPolymarketPusd(asset);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [directAddressReady, setDirectAddressReady] = useState(false);
  useEffect(() => { setDirectAddressReady(false); }, [assetKey, mode]);

  // ----- QR -----
  const qrOp = mode === 'qr' && asset ? existing.find((o) => o.method === 'qr' && o.source.chainId === asset.chainId && o.source.address === asset.address && o.stage === 'awaiting-funds') : undefined;
  const [copied, setCopied] = useState(false);

  const showAddress = async () => {
    if (!asset || !chain?.family) return;
    if (directPusd) {
      setDirectAddressReady(true);
      return;
    }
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
  useEffect(() => {
    setQuote(null); setBalance(null);
    if (mode !== 'connected' || !asset || !evmWallet) return;
    let cancelled = false;
    readSourceBalances(asset, evmWallet.address).then((b) => { if (!cancelled) setBalance(b.token); }).catch(() => {});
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
      // Balance and gas are checked against the real bridge address before the wallet prompt.
      await sendConnectedDeposit(deps, {
        polymarketWallet, asset, amountBase,
        send: async (to) => {
          await preflightTransfer(asset, evmWallet.address, to, amountBase);
          return sendFromConnectedWallet(evmWallet, asset, to, amountBase);
        },
      });
      pushToast('Sent. The bridge will convert it to pUSD in your Polymarket wallet.', 'success');
      setAmount('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Transfer failed');
    } finally { setBusy(false); }
  };

  const items = useMemo(() => chainItems(chains, mode), [chains, mode]);
  const tokens = useMemo(() => tokenItems(chain), [chain]);
  const display = directPusd ? (directAddressReady ? polymarketWallet : null) : qrOp?.bridgeAddress ?? null;

  if (mode === 'connected' && !evmWallet) {
    return <p className="rounded-[var(--radius-control)] border border-white/[0.08] px-4 py-3 text-sm text-text-muted">Your connected wallet is not available for transfers right now. Use “Another wallet or exchange” to deposit by address.</p>;
  }

  return (
    <div>
      <div className="grid grid-cols-2 gap-3">
        <SearchSelect label="Network" items={items} value={chainId} onChange={(id) => { setChainId(id); setError(null); }} searchPlaceholder="Search networks" />
        <SearchSelect label="Token" items={tokens} value={assetKey} onChange={(id) => { setAssetKey(id); setError(null); }} searchPlaceholder="Search tokens" disabled={!chain} />
      </div>
      {asset && (
        <p className="mt-2 flex justify-between text-xs text-text-dim">
          <span>{directPusd ? 'Direct transfer · no bridge' : `Bridge minimum $${asset.minUsd}`}</span>
          <span>{asset.decimals} decimals</span>
        </p>
      )}

      {mode === 'qr' && asset && chain?.family && (
        display ? (
          <div className="mt-5">
            <div className="flex flex-col items-center gap-4 rounded-[14px] border border-white/[0.08] bg-black/30 p-5 sm:flex-row sm:items-start">
              <QrCode value={display} label={`QR code for your ${chain.chainName} deposit address`} />
              <div className="min-w-0 flex-1">
                <p className="text-xs text-text-muted">{directPusd ? 'Your Polymarket wallet on Polygon' : `Your ${chain.chainName} bridge deposit address`}</p>
                <p data-testid="deposit-address" className="mt-1.5 break-all font-mono text-[13px] leading-relaxed text-white">{display}</p>
                <Button size="sm" variant="secondary" className="mt-3" onClick={() => void copy(display)} aria-label="Copy deposit address">
                  {copied ? <><Check aria-hidden="true" size={14} />Copied</> : <><Copy aria-hidden="true" size={14} />Copy address</>}
                </Button>
                <p className="mt-3 flex items-start gap-2 text-xs text-amber-200/90">
                  <AlertTriangle aria-hidden="true" size={13} className="mt-0.5 shrink-0" />
                  {directPusd
                    ? 'Send only pUSD on Polygon to this address. This is your Polymarket wallet; no bridge or conversion is involved. The sending wallet pays Polygon gas in POL.'
                    : `Send only ${asset.symbol} on ${chain.chainName}, at least $${asset.minUsd} worth. Other tokens or networks can be lost.`}
                </p>
                {directPusd && (
                  <div className="mt-4 rounded-[10px] border border-white/[0.07] p-3">
                    <p className="text-xs text-text-muted">After the Polygon transfer confirms</p>
                    <p className="mt-1 text-xs text-white/80">Refresh this balance, then choose “Polymarket wallet” above and deposit the pUSD to Perps.</p>
                    <Button size="sm" variant="secondary" className="mt-3" loading={busy} onClick={() => void (async () => {
                      setBusy(true);
                      try { await refreshWalletPusd(); } finally { setBusy(false); }
                    })()}>Refresh wallet balance</Button>
                  </div>
                )}
              </div>
            </div>
            <TwoStages directPusd={directPusd} />
          </div>
        ) : (
          <>
            <TwoStages directPusd={directPusd} />
            <Button className="mt-5 w-full" size="lg" loading={busy} onClick={() => void showAddress()}>{directPusd ? 'Show Polymarket wallet address' : 'Show deposit address'}</Button>
          </>
        )
      )}

      {mode === 'connected' && asset && (
        <div className="mt-4">
          <Input label="Amount" type="number" inputMode="decimal" suffix={asset.symbol} value={amount} onChange={(e) => setAmount(e.target.value)}
            hint={balance != null ? `Wallet balance: ${fromBaseUnits(balance, asset.decimals)} ${asset.symbol}` : undefined} />
          <dl className="mt-4 space-y-2 rounded-[var(--radius-control)] border border-white/[0.06] bg-white/[0.02] p-3.5 text-xs">
            <div className="flex justify-between"><dt className="text-text-muted">Estimated pUSD in your Polymarket wallet</dt>
              <dd className="tabular-nums">{quoting ? '…' : quote?.estToTokenBaseUnit ? fromBaseUnits(quote.estToTokenBaseUnit, PUSD_DECIMALS) : '—'}</dd></div>
            <div className="flex justify-between"><dt className="text-text-muted">Network fee (est.)</dt><dd className="tabular-nums">{quote?.fees.gasUsd != null ? `$${quote.fees.gasUsd.toFixed(4)}` : '—'}</dd></div>
            <div className="flex justify-between"><dt className="text-text-muted">{quote?.fees.appFeeLabel ?? 'Bridge fee'}</dt><dd className="tabular-nums">{quote?.fees.appFeeUsd != null ? `$${quote.fees.appFeeUsd.toFixed(2)}` : '—'}</dd></div>
            <div className="flex justify-between"><dt className="text-text-muted">Price impact</dt><dd className="tabular-nums">{quote?.fees.totalImpactUsd != null ? `$${quote.fees.totalImpactUsd.toFixed(4)}` : '—'}</dd></div>
            <div className="flex justify-between"><dt className="text-text-muted">Estimated time</dt><dd className="tabular-nums">{quote?.estCheckoutTimeMs != null ? `${Math.max(1, Math.round(quote.estCheckoutTimeMs / 1000))}s` : '—'}</dd></div>
          </dl>
          <TwoStages />
          <Button className="mt-5 w-full" size="lg" loading={busy} disabled={!quote || busy} onClick={() => void send()}>
            Send {amount || ''} {asset.symbol} from your wallet
          </Button>
          <p className="mt-2 text-center text-xs text-text-dim">Your wallet switches to {asset.chainName} to send, then back to Polygon.</p>
        </div>
      )}

      {error && <p role="alert" className="mt-3 text-sm text-red">{error}</p>}
    </div>
  );
}
