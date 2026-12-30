'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { ClipboardPaste, ScanLine, X } from 'lucide-react';
import { Button, Input } from '@/components/ui';
import { pushToast } from '@/lib/toast-store';
import { usd } from '@/lib/format-account';
import { fromBaseUnits, isValidAddressForFamily, requireRevalidatedAsset, type BridgeAsset, type BridgeChain } from '@/lib/bridge/assets';
import { executeWithdraw, reviewWithdraw, type FundingDeps, type WithdrawReview } from '@/lib/bridge/flows';
import { QUOTE_MAX_AGE_MS } from '@/lib/bridge/ops';
import { SearchSelect, type SelectItem } from './search-select';
import { formatEther } from 'viem';

/** Strip payment-URI wrappers (`ethereum:0x…@1?value=`, `solana:…`, `bitcoin:…?amount=`). */
export function addressFromScan(raw: string): string {
  const s = raw.trim();
  const m = s.match(/^[a-z]+:(?:\/\/)?([^?@/]+)/i);
  return (m ? m[1] : s).trim();
}

type BarcodeDetectorCtor = new (opts: { formats: string[] }) => { detect(src: CanvasImageSource): Promise<{ rawValue: string }[]> };

function QrScanner({ onResult, onClose }: { onResult: (text: string) => void; onClose: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let stream: MediaStream | null = null;
    let stopped = false;
    (async () => {
      try {
        const Detector = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector!;
        const detector = new Detector({ formats: ['qr_code'] });
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        const v = videoRef.current!;
        v.srcObject = stream;
        await v.play();
        while (!stopped) {
          const codes = await detector.detect(v).catch(() => []);
          if (codes[0]?.rawValue) { onResult(codes[0].rawValue); return; }
          await new Promise((r) => setTimeout(r, 250));
        }
      } catch {
        setError('Camera unavailable. Paste the address instead.');
      }
    })();
    return () => { stopped = true; stream?.getTracks().forEach((t) => t.stop()); };
  }, [onResult]);
  return (
    <div className="mt-3 overflow-hidden rounded-[12px] border border-white/[0.1] bg-black">
      <div className="flex items-center justify-between px-3 py-2 text-xs text-text-muted">
        <span>Point the camera at the recipient&apos;s QR code</span>
        <button type="button" onClick={onClose} aria-label="Close scanner" className="hit-44 rounded p-1 hover:text-white focus-ring"><X aria-hidden="true" size={14} /></button>
      </div>
      {error ? <p className="px-3 pb-3 text-sm text-red">{error}</p> : <video ref={videoRef} muted playsInline className="aspect-video w-full object-cover" />}
    </div>
  );
}

export function WithdrawExternal({
  chains, assetsRevalidate, polymarketWallet, deps, withdrawable, disabled,
}: {
  chains: BridgeChain[];
  assetsRevalidate: () => Promise<BridgeAsset[] | null>;
  polymarketWallet: string;
  deps: FundingDeps;
  withdrawable: number;
  disabled: boolean;
}) {
  const [chainId, setChainId] = useState<string | null>(() => chains.find((c) => c.chainId === '8453')?.chainId ?? chains.find((c) => c.family)?.chainId ?? null);
  const chain = chains.find((c) => c.chainId === chainId);
  const [assetKey, setAssetKey] = useState<string | null>(null);
  useEffect(() => {
    if (chain && !chain.assets.some((a) => a.key === assetKey)) setAssetKey((chain.assets.find((a) => a.symbol === 'USDC') ?? chain.assets[0])?.key ?? null);
  }, [chain, assetKey]);
  const asset = chain?.assets.find((a) => a.key === assetKey) ?? null;
  const [recipient, setRecipient] = useState('');
  const [amount, setAmount] = useState('');
  const [review, setReview] = useState<WithdrawReview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const canScan = typeof window !== 'undefined' && 'BarcodeDetector' in window && !!navigator.mediaDevices?.getUserMedia;

  // Any change invalidates the review.
  useEffect(() => { setReview(null); setError(null); }, [chainId, assetKey, recipient, amount]);

  const recipientOk = !!chain?.family && recipient.trim() !== '' && isValidAddressForFamily(chain.family, recipient.trim());

  const chainItems: SelectItem[] = useMemo(() => chains.map((c) => ({
    id: c.chainId, label: c.chainName, keywords: c.chainId,
    disabledReason: c.family ? undefined : 'Not available: the bridge documents no address type for this network',
  })), [chains]);
  const tokenItems: SelectItem[] = useMemo(() => {
    if (!chain) return [];
    const counts = new Map<string, number>();
    chain.assets.forEach((a) => counts.set(a.symbol, (counts.get(a.symbol) ?? 0) + 1));
    return chain.assets.map((a) => ({ id: a.key, label: a.symbol, sub: (counts.get(a.symbol) ?? 0) > 1 ? `${a.address.slice(0, 6)}…${a.address.slice(-4)}` : undefined, keywords: `${a.name} ${a.address}` }));
  }, [chain]);

  const doReview = async () => {
    if (!asset || !chain) return;
    setBusy(true); setError(null);
    try {
      const fresh = await assetsRevalidate();
      const current = requireRevalidatedAsset(fresh, asset.key);
      setReview(await reviewWithdraw(deps, { polymarketWallet, destination: current, family: chain.family, recipient, amount, withdrawable }));
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not review this withdrawal'); }
    finally { setBusy(false); }
  };

  const confirm = async () => {
    if (!review || disabled || busy || review.polymarketWallet !== polymarketWallet ||
      review.recipient !== recipient.trim() || review.amount !== amount || review.destination.key !== asset?.key ||
      Number(amount) > withdrawable) return;
    setBusy(true); setError(null);
    try {
      const current = requireRevalidatedAsset(await assetsRevalidate(), review.destination.key);
      if (current.decimals !== review.destination.decimals || current.minUsd !== review.destination.minUsd) {
        setReview(null);
        throw new Error('Network requirements changed. Review the withdrawal again.');
      }
      const op = await executeWithdraw(deps, review);
      pushToast(op.stage === 'bridging' ? 'Sent to the bridge. Tracking delivery.' : 'Withdrawal requested from Perps. It continues once confirmed.', 'success');
      setReview(null); setAmount('');
    } catch (e) { setError(e instanceof Error ? e.message : 'Withdrawal failed'); }
    finally { setBusy(false); }
  };

  const matches = review && review.recipient === recipient.trim() && review.amount === amount &&
    review.destination.key === asset?.key && review.polymarketWallet === polymarketWallet;
  const age = review ? now - review.quote.at : 0;
  const stale = age > QUOTE_MAX_AGE_MS;
  const q = review?.quote;

  return (
    <div>
      <div className="grid grid-cols-2 gap-3">
        <SearchSelect label="Network" items={chainItems} value={chainId} onChange={setChainId} searchPlaceholder="Search networks" />
        <SearchSelect label="Receive as" items={tokenItems} value={assetKey} onChange={setAssetKey} searchPlaceholder="Search tokens" disabled={!chain} />
      </div>

      <div className="mt-4">
        <Input label={`Recipient address on ${chain?.chainName ?? 'the destination network'}`} value={recipient} onChange={(e) => setRecipient(e.target.value)}
          spellCheck={false} autoCapitalize="off" autoComplete="off" className="font-mono"
          aria-invalid={recipient !== '' && !recipientOk}
          hint={recipient !== '' && !recipientOk ? `Not a valid ${chain?.chainName ?? ''} address.` : undefined} />
        <div className="mt-2 flex gap-2">
          <Button size="sm" variant="ghost" onClick={async () => { try { setRecipient((await navigator.clipboard.readText()).trim()); } catch { pushToast('Paste is blocked. Long-press the field to paste.', 'error'); } }}>
            <ClipboardPaste aria-hidden="true" size={14} />Paste
          </Button>
          {canScan && <Button size="sm" variant="ghost" onClick={() => setScanning((s) => !s)}><ScanLine aria-hidden="true" size={14} />Scan QR</Button>}
        </div>
        {scanning && <QrScanner onClose={() => setScanning(false)} onResult={(t) => { setRecipient(addressFromScan(t)); setScanning(false); }} />}
      </div>

      <div className="mt-4">
        <Input label="Amount" type="number" inputMode="decimal" suffix="pUSD" value={amount} onChange={(e) => setAmount(e.target.value)}
          aria-invalid={amount !== '' && (!(Number(amount) > 0) || Number(amount) > withdrawable)}
          hint={`Up to ${usd(withdrawable)} is withdrawable now.${asset ? ` Bridge minimum $${asset.minUsd}.` : ''}`} />
        <button type="button" disabled={withdrawable <= 0} onClick={() => setAmount((Math.floor(withdrawable * 100) / 100).toString())}
          className="mt-2 rounded-[calc(var(--radius-control)-4px)] border border-border px-3 py-2 text-xs font-medium text-text-muted transition-colors hover:text-white disabled:opacity-40 focus-ring md:py-1">Max</button>
      </div>

      {!review || !matches ? (
        <Button className="mt-5 w-full" size="lg" variant="secondary" loading={busy} disabled={disabled || !asset || !recipientOk || !(Number(amount) > 0)} onClick={() => void doReview()}>
          Review withdrawal
        </Button>
      ) : (
        <div className="mt-5 rounded-[14px] border border-white/[0.1] bg-white/[0.02] p-4">
          <p className="text-sm font-medium">Review</p>
          <dl className="mt-3 space-y-2 text-xs">
            <div className="flex justify-between gap-4"><dt className="text-text-muted">Network</dt><dd>{review.destination.chainName}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-text-muted">Asset</dt><dd>{review.destination.symbol} <span className="text-text-dim">{review.destination.address.slice(0, 6)}…{review.destination.address.slice(-4)}</span></dd></div>
            <div className="flex justify-between gap-4"><dt className="text-text-muted">Amount from Perps</dt><dd className="tabular-nums">{review.amount} pUSD</dd></div>
            <div className="gap-4"><dt className="text-text-muted">Recipient</dt><dd className="mt-1 break-all font-mono text-[12px]">{review.recipient}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-text-muted">Polygon transfer gas</dt><dd className="tabular-nums">
              {review.transferPreflight.mode === 'relayed' ? 'Covered by Polymarket relayer' : review.transferPreflight.mode === 'direct' ? `≈ ${Number(formatEther(review.transferPreflight.estimatedGas)).toFixed(6)} POL · paid by you` : 'Unavailable for this wallet'}
            </dd></div>
            {review.transferPreflight.mode === 'direct' && <div className="flex justify-between gap-4"><dt className="text-text-muted">POL available</dt><dd className="tabular-nums">{Number(formatEther(review.transferPreflight.availablePol)).toFixed(6)} POL</dd></div>}
            <div className="flex justify-between gap-4"><dt className="text-text-muted">Bridge route gas (est.)</dt><dd className="tabular-nums">{q?.fees.gasUsd != null ? `$${q.fees.gasUsd.toFixed(4)}` : '—'} <span className="text-text-dim">in route quote</span></dd></div>
            <div className="flex justify-between gap-4"><dt className="text-text-muted">{q?.fees.appFeeLabel ?? 'Bridge fee'}</dt><dd className="tabular-nums">{q?.fees.appFeeUsd != null ? `$${q.fees.appFeeUsd.toFixed(2)}` : '—'}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-text-muted">Price impact</dt><dd className="tabular-nums">{q?.fees.totalImpactUsd != null ? `$${q.fees.totalImpactUsd.toFixed(4)}` : '—'}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-white">Estimated received</dt>
              <dd className="tabular-nums text-white">{q?.estToTokenBaseUnit ? `${fromBaseUnits(q.estToTokenBaseUnit, review.destination.decimals)} ${review.destination.symbol}` : q?.estOutputUsd != null ? `≈ $${q.estOutputUsd.toFixed(2)}` : '—'}</dd></div>
            {q?.fees.minReceived != null && <div className="flex justify-between gap-4"><dt className="text-text-muted">Minimum after slippage</dt><dd className="tabular-nums">${q.fees.minReceived.toFixed(2)}</dd></div>}
            {q?.estCheckoutTimeMs != null && <div className="flex justify-between gap-4"><dt className="text-text-muted">Estimated time</dt><dd className="tabular-nums">{Math.max(1, Math.round(q.estCheckoutTimeMs / 1000))}s</dd></div>}
          </dl>
          <p className="mt-3 text-xs text-text-dim">
            Perps first returns pUSD to your Polymarket wallet. Then that wallet sends pUSD to a bridge address created for this recipient. The Polygon transfer fee above is separate from bridge-route costs. A fresh quote is checked before the second step.
          </p>
          {review.transferPreflight.mode === 'relayed' && <p className="mt-2 text-xs text-text-dim">The relayer pays the Polygon transaction gas; the network still charges a fee.</p>}
          {review.transferPreflight.mode === 'unsupported' && <p role="alert" className="mt-2 text-xs text-amber-300">{review.transferPreflight.reason} Use an EOA with POL or switch to a Polymarket Deposit Wallet before continuing.</p>}
          {stale ? (
            <Button className="mt-4 w-full" variant="secondary" loading={busy} onClick={() => void doReview()}>Quote expired — refresh</Button>
          ) : (
            <div className="mt-4 flex gap-2">
              <Button variant="ghost" onClick={() => setReview(null)}>Edit</Button>
              <Button className="flex-1" loading={busy} disabled={disabled || Number(amount) > withdrawable || review.transferPreflight.mode === 'unsupported'} onClick={() => void confirm()}>Confirm withdrawal</Button>
            </div>
          )}
          {!stale && <p className="mt-2 text-center text-[11px] text-text-dim tabular-nums">Quote valid for {Math.max(0, Math.ceil((QUOTE_MAX_AGE_MS - age) / 1000))}s</p>}
        </div>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-red">{error}</p>}
    </div>
  );
}
