'use client';

import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { Check, ExternalLink, Loader2, X } from 'lucide-react';
import { Button, Input } from '@/components/ui';
import { pushToast } from '@/lib/toast-store';
import { MIN_DEPOSIT_PUSD } from '@/lib/polymarket/funding';
import { fromBaseUnits, PUSD_DECIMALS } from '@/lib/bridge/assets';
import { BRIDGE_SUPPORT_URL, DEPOSIT_RECOVERY_URL } from '@/lib/bridge/client';
import { explorerTx } from '@/lib/bridge/evm';
import { continueWithdraw, FlowError, moveDepositToPerps, reconcile, type FundingDeps } from '@/lib/bridge/flows';
import { fundsLocation, useFundingOps, type FundingOp } from '@/lib/bridge/ops';

const short = (s: string) => (s.length > 14 ? `${s.slice(0, 6)}…${s.slice(-4)}` : s);


function steps(op: FundingOp): { label: string; state: 'done' | 'active' | 'todo' | 'failed' }[] {
  const receivedNonPusd = op.kind === 'deposit' && !!op.walletReceivedAssetAddress;
  const order = op.kind === 'deposit'
    ? receivedNonPusd
      ? ['awaiting-funds', 'bridging', 'asset-in-wallet', 'perps-pending', 'credited']
      : ['awaiting-funds', 'bridging', 'in-wallet', 'perps-pending', 'credited']
    : ['perps-withdrawing', 'in-wallet', 'bridging', 'delivered'];
  const labels = op.kind === 'deposit'
    ? receivedNonPusd
      ? [`${op.source.symbol} sent`, 'Bridge completed', 'USDC.e in Polymarket wallet', 'Sent to Perps', 'Ready to trade']
      : [`${op.source.symbol} sent`, 'Bridged to pUSD', 'In Polymarket wallet', 'Sent to Perps', 'Ready to trade']
    : ['Leaving Perps', 'In Polymarket wallet', 'Sent to bridge', `Delivered as ${op.destination.symbol}`];
  const failedAt = op.stage === 'failed' ? (op.error?.stage === 'bridge' ? order.indexOf(op.kind === 'deposit' ? 'bridging' : 'bridging') : 0) : -1;
  const idx = op.stage === 'failed' ? failedAt : order.indexOf(op.stage);
  return labels.map((label, i) => ({
    label,
    state: op.stage === 'failed' && i === failedAt ? 'failed'
      : i < idx || (i === idx && (op.stage === 'credited' || op.stage === 'delivered')) ? 'done'
      : i === idx ? 'active' : 'todo',
  }));
}

export function OperationCard({ op, deps, walletPusd, onPerpsUpdate }: { op: FundingOp; deps: FundingDeps; walletPusd: bigint | null; onPerpsUpdate?: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const previousStage = useRef(op.stage);
  useEffect(() => {
    const wasPending = previousStage.current === 'perps-pending';
    previousStage.current = op.stage;
    if (op.kind === 'deposit' && wasPending && op.stage === 'credited') void onPerpsUpdate?.();
  }, [op.kind, op.stage, onPerpsUpdate]);
  const verifiedReceived = op.kind === 'deposit' && op.walletReceivedPusdBase ? BigInt(op.walletReceivedPusdBase) : null;
  const availableForThisTransfer = verifiedReceived != null && walletPusd != null
    ? (verifiedReceived < walletPusd ? verifiedReceived : walletPusd) : null;
  const suggested = availableForThisTransfer && availableForThisTransfer > BigInt(0)
    ? fromBaseUnits(availableForThisTransfer, PUSD_DECIMALS) : '';
  const [edited, setPerpsAmount] = useState<string | null>(null);
  const perpsAmount = edited ?? suggested;

  const run = async (fn: () => Promise<unknown>, success?: string) => {
    setBusy(true);
    setNote(null);
    try {
      await fn();
      if (success) pushToast(success, 'success');
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Something went wrong';
      setNote(msg);
      if (!(e instanceof FlowError && e.code === 'quote-changed')) pushToast(msg, 'error');
    } finally {
      setBusy(false);
    }
  };

  const title = op.kind === 'deposit'
    ? `Deposit ${op.source.symbol} from ${op.source.chainName}`
    : `Withdraw ${op.amount} pUSD to ${op.destination.symbol} on ${op.destination.chainName}`;
  const finished = op.kind === 'deposit' ? op.stage === 'credited' : op.stage === 'delivered';
  const sourceTx = op.kind === 'deposit' ? op.sourceTxHash : op.transferTxHash;
  const sourceChain = op.kind === 'deposit' ? op.source.chainId : '137';

  return (
    <li className="rounded-[14px] border border-white/[0.08] bg-white/[0.015] p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium">{title}</p>
          <p className="mt-0.5 text-xs text-text-dim">{new Date(op.createdAt).toLocaleString()}</p>
        </div>
        {(finished || op.stage === 'failed') && !op.action && !op.needsCheck && (
          <button type="button" aria-label="Dismiss" onClick={() => useFundingOps.getState().remove(op.id)}
            className="hit-44 rounded p-1 text-text-dim hover:text-white focus-ring"><X aria-hidden="true" size={14} /></button>
        )}
      </div>

      {!op.needsCheck && <ol className="mt-4 grid gap-2" style={{ gridTemplateColumns: `repeat(${steps(op).length}, minmax(0,1fr))` }}>
        {steps(op).map((s) => (
          <li key={s.label} className="min-w-0">
            <span className={clsx('block h-1 rounded-full',
              s.state === 'done' ? 'bg-green' : s.state === 'active' ? 'bg-white/60' : s.state === 'failed' ? 'bg-red' : 'bg-white/[0.08]')} />
            <span className={clsx('mt-1.5 block truncate text-[11px]', s.state === 'todo' ? 'text-text-dim' : 'text-white/80')} title={s.label}>{s.label}</span>
          </li>
        ))}
      </ol>}

      <p className="mt-3 flex items-start gap-2 text-[13px] text-white/75" aria-live="polite">
        {op.action ? <Loader2 aria-hidden="true" size={14} className="mt-0.5 shrink-0 animate-spin" />
          : finished && !op.needsCheck ? <Check aria-hidden="true" size={14} className="mt-0.5 shrink-0 text-green" /> : null}
        <span><span className="text-text-dim">Funds: </span>{op.needsCheck ? 'Unknown until checked.' : fundsLocation(op)}</span>
      </p>
      {!op.needsCheck && op.bridgeStatus && !finished && <p className="mt-1 text-xs text-text-dim">Bridge status: {op.bridgeStatus.replace(/_/g, ' ').toLowerCase()}</p>}
      {op.kind === 'deposit' && op.lastBridgeCheckAt != null && (
        <p className="mt-1 text-xs text-text-dim">Last checked: {new Date(op.lastBridgeCheckAt).toLocaleTimeString()} {op.bridgeCheckError ? '· verification needs retry' : '· status refreshed'}</p>
      )}
      {(op.error || note) && <p className="mt-2 text-xs text-amber-300">{note ?? op.error?.message}</p>}

      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {sourceTx && (explorerTx(sourceChain, sourceTx)
          ? <a className="inline-flex items-center gap-1 text-text-muted hover:text-white" href={explorerTx(sourceChain, sourceTx)!} target="_blank" rel="noopener noreferrer">Source tx {short(sourceTx)}<ExternalLink aria-hidden="true" size={11} /></a>
          : <span className="text-text-muted">Source tx {short(sourceTx)}</span>)}
        {op.bridgeTxHash && (explorerTx(op.kind === 'deposit' ? '137' : op.destination.chainId, op.bridgeTxHash)
          ? <a className="inline-flex items-center gap-1 text-text-muted hover:text-white" href={explorerTx(op.kind === 'deposit' ? '137' : op.destination.chainId, op.bridgeTxHash)!} target="_blank" rel="noopener noreferrer">Destination tx {short(op.bridgeTxHash)}<ExternalLink aria-hidden="true" size={11} /></a>
          : <span className="text-text-muted">Destination tx {short(op.bridgeTxHash)}</span>)}
        {!op.needsCheck && op.kind === 'deposit' && op.walletReceivedPusdBase && <span className="text-text-muted">Verified pUSD receipt {fromBaseUnits(op.walletReceivedPusdBase, PUSD_DECIMALS)} pUSD</span>}
        {!op.needsCheck && op.kind === 'deposit' && op.walletReceivedAssetBase && <span className="text-text-muted">Verified Polygon USDC.e receipt {fromBaseUnits(op.walletReceivedAssetBase, PUSD_DECIMALS)} USDC.e · not yet Perps collateral</span>}
        {op.kind === 'deposit' && op.perpsTxHash && (
          <a className="inline-flex items-center gap-1 text-text-muted hover:text-white" href={explorerTx('137', op.perpsTxHash) ?? '#'} target="_blank" rel="noopener noreferrer">Perps deposit {short(op.perpsTxHash)}<ExternalLink aria-hidden="true" size={11} /></a>
        )}
        {op.bridgeAddress && <span className="text-text-dim">Bridge address {short(op.bridgeAddress)}</span>}
      </div>

      {/* Next action, only when it is safe. */}
      <div className="mt-4 flex flex-wrap items-end gap-2">
        {!op.needsCheck && op.kind === 'deposit' && op.stage === 'asset-in-wallet' && (
          <p className="w-full text-xs text-amber-200">
            USDC.e is verified in your Polymarket wallet, but the current PerpsX deposit action accepts pUSD only. Nothing was moved to Perps. Do not deposit again; use the official Polymarket Perps funding flow to finish, or contact support.
          </p>
        )}
        {op.needsCheck && (
          <Button size="sm" variant="secondary" loading={busy} onClick={() => void run(async () => {
            const { found } = await reconcile(deps, op.id);
            setNote(found ? 'Found it. Tracking resumed.' : 'No matching confirmation yet. Tracking remains locked to prevent a duplicate transfer. Do not send again; check later or contact support.');
          })}>Check status</Button>
        )}

        {!op.needsCheck && op.kind === 'deposit' && op.stage === 'in-wallet' && (
          <>
            <div className="w-36">
              <Input label="Amount to Perps" type="number" inputMode="decimal" suffix="pUSD" value={perpsAmount}
                onChange={(e) => setPerpsAmount(e.target.value)}
                aria-invalid={perpsAmount !== '' && !(Number(perpsAmount) >= MIN_DEPOSIT_PUSD)} />
            </div>
            <Button size="sm" loading={busy} disabled={!!op.action || !(Number(perpsAmount) >= MIN_DEPOSIT_PUSD)}
              onClick={() => void run(async () => {
                await moveDepositToPerps(deps, op.id, Number(perpsAmount));
                await onPerpsUpdate?.();
              }, 'Deposit sent to Perps')}>
              Deposit to Perps
            </Button>
            {Number(perpsAmount) > 0 && Number(perpsAmount) < MIN_DEPOSIT_PUSD && (
              <p className="w-full text-xs text-amber-300">The Perps minimum is {MIN_DEPOSIT_PUSD} pUSD. Smaller amounts stay in your Polymarket wallet.</p>
            )}
          </>
        )}

        {!op.needsCheck && op.kind === 'withdraw' && op.stage === 'in-wallet' && !op.action && (
          op.error?.stage === 'quote' && op.reviewedQuote ? (
            <>
              <p className="w-full text-xs text-white/75">
                New estimate: {op.reviewedQuote.estToTokenBaseUnit ? fromBaseUnits(op.reviewedQuote.estToTokenBaseUnit, op.destination.decimals) : '—'} {op.destination.symbol}
                {op.reviewedQuote.fees.minReceived != null && <> · at least ${op.reviewedQuote.fees.minReceived.toFixed(2)}</>}
              </p>
              <Button size="sm" loading={busy} onClick={() => void run(() => continueWithdraw(deps, op.id, { acceptQuote: op.reviewedQuote! }), 'Sent to the bridge')}>Accept new quote and send</Button>
            </>
          ) : (
            <Button size="sm" loading={busy} onClick={() => void run(() => continueWithdraw(deps, op.id), 'Sent to the bridge')}>Send to bridge</Button>
          )
        )}

        {op.stage === 'failed' && op.error?.stage === 'bridge' && (
          <a href={BRIDGE_SUPPORT_URL} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-white underline decoration-white/30 underline-offset-2">
            Contact the bridge provider&apos;s support<ExternalLink aria-hidden="true" size={11} />
          </a>
        )}
        {op.kind === 'deposit' && op.stage === 'awaiting-funds' && op.method === 'qr' && (
          <a href={DEPOSIT_RECOVERY_URL} target="_blank" rel="noopener noreferrer" className="text-xs text-text-dim underline decoration-white/20 underline-offset-2 hover:text-white">
            Sent the wrong token? Deposit recovery
          </a>
        )}
      </div>
    </li>
  );
}
