/**
 * Funding flows across the bridge and Perps. Every external effect comes in
 * through `FundingDeps`, so the same code runs in the app and in tests.
 *
 * Money only moves inside a `begin`/`end` pair on the operation, which is the
 * duplicate-submission guard (see ops.ts).
 */
import {
  BridgeDataError,
  isValidAddressForFamily,
  PUSD_ADDRESS,
  PUSD_DECIMALS,
  POLYGON_CHAIN_ID,
  USDC_E_ADDRESS,
  bridgeDestinationToken,
  bridgeMayDeliverUsdcE,
  toBaseUnits,
  type AddressFamily,
  type BridgeAddresses,
  type BridgeAsset,
} from './assets';
import type { BridgeQuote, BridgeTransaction, QuoteRequest } from './client';
import { depositPolicy } from './deposit-policy';
import { FundingWalletMismatchError, validateDepositAmount } from '@/lib/polymarket/funding';
import { assertBetaClientAction } from '@/lib/beta-client';
import {
  depositStageFromBridge,
  matchBridgeTx,
  newOpId,
  quoteWorsened,
  QUOTE_MAX_AGE_MS,
  txBaselineIdentity,
  txIdentity,
  wasInBridgeBaseline,
  type DepositOp,
  type FundingOp,
  type OpAction,
  type WithdrawOp,
} from './ops';

export interface FundingDeps {
  bridge: {
    createDepositAddresses(wallet: string): Promise<BridgeAddresses>;
    createWithdrawalAddresses(req: { polymarketWallet: string; toChainId: string; toTokenAddress: string; recipient: string; amountBase: bigint }): Promise<{ addresses: BridgeAddresses; sponsorshipGrant: string | null }>;
    getQuote(req: QuoteRequest): Promise<BridgeQuote>;
    getStatus(bridgeAddress: string, options?: { limit?: number; cursor?: string | null }): Promise<{ transactions: BridgeTransaction[]; nextCursor?: string | null }>;
  };
  perps: {
    /** Active authenticated account. Funding reviews must never outlive this identity. */
    currentWallet(): string | null;
    /** Approvals + depositToPerps + wait for credit (the existing direct-wallet deposit). */
    deposit(polymarketWallet: string, amount: number, intent: string): Promise<{ settled: boolean; transactionHash: string | null }>;
    /** withdrawFromPerps + track by id. */
    withdraw(amount: number, expectedWallet: string, intent: string): Promise<{ settled: boolean; withdrawalId: string }>;
    depositStatus(hash: string): Promise<'confirmed' | 'pending' | 'removed' | 'unknown'>;
    withdrawalStatus(id: string, since: number): Promise<'confirmed' | 'pending' | 'failed' | 'removed' | 'unknown'>;
    findRecentDeposit(amountBase: bigint, since: number): Promise<string | null>;
    findRecentWithdrawal(amountBase: bigint, since: number): Promise<string | null>;
  };
  wallet: {
    readPusd(polymarketWallet: string): Promise<bigint>;
    /** Verifies a successful Polygon receipt and sums pUSD Transfer logs to this exact wallet. */
    verifyBridgeReceipt(txHash: string, polymarketWallet: string, tokenAddress?: string): Promise<bigint | null>;
    withdrawalPreflight(amountBase: bigint): Promise<WithdrawalPreflight>;
    /** transferErc20 of pUSD from the Polymarket wallet (owner signer). Resolves with the tx hash. */
    transferPusd(to: string, amountBase: bigint, sponsorshipGrant: string | null | undefined, expectedWallet: string, intent: string): Promise<string>;
  };
  ops: {
    get(id: string): FundingOp | undefined;
    all(): FundingOp[];
    add(op: FundingOp): Promise<void>;
    update(id: string, patch: Partial<FundingOp>): FundingOp | null;
    begin(id: string, name: OpAction): Promise<boolean>;
    end(id: string, patch?: Partial<FundingOp>): void;
  };
  now(): number;
  sleep(ms: number): Promise<void>;
}

export class FlowError extends Error {
  constructor(message: string, readonly code:
    | 'invalid' | 'below-minimum' | 'unsupported' | 'busy' | 'needs-check' | 'rejected'
    | 'not-arrived' | 'quote-changed' | 'insufficient' | 'account-mismatch' | 'failed') {
    super(message);
    this.name = 'FlowError';
  }
}

function assertActiveWallet(deps: FundingDeps, expected: string) {
  const current = deps.perps.currentWallet();
  if (!current || current.toLowerCase() !== expected.toLowerCase()) {
    throw new FlowError('The active Polymarket account changed. Switch back to the account shown in this funding flow before continuing. No funds were moved.', 'account-mismatch');
  }
}

/** Wallet "user rejected" errors (EIP-1193 code 4001), across wallet libraries. */
export function isUserRejection(e: unknown): boolean {
  const any = e as { code?: unknown; name?: unknown; message?: unknown; cause?: unknown };
  if (any?.code === 4001 || any?.name === 'UserRejectedRequestError') return true;
  if (typeof any?.message === 'string' && /user (rejected|denied|cancel)|rejected the request|cancelled signing|cancelled in wallet/i.test(any.message)) return true;
  return any?.cause ? isUserRejection(any.cause) : false;
}

const claimedBy = (deps: FundingDeps, exceptId: string) =>
  new Set(deps.ops.all().filter((o) => o.id !== exceptId && o.matchedTx).map((o) => o.matchedTx as string));

function assetRef(a: BridgeAsset) {
  return { minUsd: a.minUsd, chainId: a.chainId, chainName: a.chainName, address: a.address, symbol: a.symbol, decimals: a.decimals };
}

// ---------------- Deposits ----------------

/**
 * "Deposit from another wallet or exchange": create (or reuse) the bridge
 * address for the chain's family and track incoming transfers to it.
 */
export async function startQrDeposit(deps: FundingDeps, args: { polymarketWallet: string; asset: BridgeAsset; family: AddressFamily }): Promise<DepositOp> {
  assertBetaClientAction('new-risk');
  assertActiveWallet(deps, args.polymarketWallet);
  const open = deps.ops.all().find((o): o is DepositOp => o.kind === 'deposit' && o.method === 'qr'
    && o.polymarketWallet.toLowerCase() === args.polymarketWallet.toLowerCase()
    && o.source.chainId === args.asset.chainId && o.source.address === args.asset.address && o.stage === 'awaiting-funds');
  if (open) return open;
  const addresses = await deps.bridge.createDepositAddresses(args.polymarketWallet);
  const bridgeAddress = addresses[args.family];
  if (!bridgeAddress) throw new FlowError(`The bridge returned no ${args.family.toUpperCase()} address for ${args.asset.chainName}.`, 'unsupported');
  const [before, baseline] = await Promise.all([
    deps.wallet.readPusd(args.polymarketWallet).catch(() => null),
    deps.bridge.getStatus(bridgeAddress, { limit: 100 }).catch(() => null),
  ]);
  if (!baseline) throw new FlowError('Could not check the existing bridge activity for this address. Retry before sending funds.', 'failed');
  const t = deps.now();
  const op: DepositOp = {
    id: newOpId(), kind: 'deposit', method: 'qr', family: args.family, source: assetRef(args.asset),
    polymarketWallet: args.polymarketWallet, createdAt: t, updatedAt: t, action: null, needsCheck: false,
    bridgeAddress, bridgeStatus: null, bridgeTxHash: null, matchedTx: null,
    baselineTxs: baseline.transactions.flatMap((tx) => [txIdentity(tx), txBaselineIdentity(tx)]),
    baselineComplete: baseline.nextCursor == null, walletReceivedPusdBase: null, lastBridgeCheckAt: t, bridgeCheckError: false, error: null,
    sourceAmountBase: null, sourceTxHash: null, walletPusdBefore: before == null ? null : before.toString(),
    stage: 'awaiting-funds', perpsAmount: null, perpsTxHash: null,
  };
  await deps.ops.add(op);
  return op;
}

/** Quote a deposit into the Polymarket wallet and check the bridge minimum (USD). */
export async function quoteDeposit(deps: FundingDeps, args: { polymarketWallet: string; asset: BridgeAsset; amount: string }) {
  let amountBase: bigint;
  try { amountBase = toBaseUnits(args.amount, args.asset.decimals); } catch (e) { throw new FlowError(e instanceof BridgeDataError ? e.message : 'Enter a valid amount', 'invalid'); }
  if (amountBase <= BigInt(0)) throw new FlowError('Enter an amount greater than zero', 'invalid');
  const quote = await deps.bridge.getQuote({
    fromAmountBaseUnit: amountBase.toString(), fromChainId: args.asset.chainId, fromTokenAddress: args.asset.address,
    // Request the documented final bridge asset. The status API can still
    // expose USDC.e as an intermediate output on observed routes.
    recipientAddress: args.polymarketWallet, toChainId: POLYGON_CHAIN_ID, toTokenAddress: PUSD_ADDRESS,
  });
  if (quote.estInputUsd != null && quote.estInputUsd < args.asset.minUsd) {
    throw new FlowError(`The bridge minimum for ${args.asset.symbol} on ${args.asset.chainName} is $${args.asset.minUsd}. This amount is about $${quote.estInputUsd.toFixed(2)}.`, 'below-minimum');
  }
  const policy = depositPolicy(args.asset, amountBase, quote);
  if (!policy) throw new FlowError('The bridge could not verify net pUSD. Request a new quote.', 'failed');
  if (!policy.sufficient) throw new FlowError(`After fees this route may deliver only ${policy.net} pUSD. Try at least ${policy.minimum} ${args.asset.symbol} and check the new quote.`, 'below-minimum');
  return { amountBase, quote, policy };
}

/**
 * "Deposit from connected wallet" for EVM source chains: send the source asset
 * from the connected wallet to the Polymarket wallet's EVM bridge address.
 */
export async function sendConnectedDeposit(
  deps: FundingDeps,
  args: { polymarketWallet: string; asset: BridgeAsset; amountBase: bigint; reviewedQuote: BridgeQuote; preflight?: (to: string) => Promise<unknown>; send: (to: string) => Promise<string> },
): Promise<DepositOp> {
  assertActiveWallet(deps, args.polymarketWallet);
  assertBetaClientAction('new-risk');
  const policy = depositPolicy(args.asset, args.amountBase, args.reviewedQuote);
  if (!policy?.sufficient) throw new FlowError('Review a quote covering the Perps minimum first.', 'below-minimum');
  const addresses = await deps.bridge.createDepositAddresses(args.polymarketWallet);
  if (!addresses.evm) throw new FlowError('The bridge returned no EVM deposit address.', 'unsupported');
  // Run all read-only balance, allowance and gas checks before persisting an
  // operation or opening the wallet. A failed preflight is known not to have
  // broadcast, so it must never become an ambiguous pending transfer.
  await args.preflight?.(addresses.evm);
  assertActiveWallet(deps, args.polymarketWallet);
  const [before, baseline] = await Promise.all([
    deps.wallet.readPusd(args.polymarketWallet).catch(() => null),
    deps.bridge.getStatus(addresses.evm, { limit: 100 }).catch(() => null),
  ]);
  if (!baseline) throw new FlowError('Could not check the existing bridge activity for this address. Retry before sending funds.', 'failed');
  const t = deps.now();
  const op: DepositOp = {
    id: newOpId(), kind: 'deposit', method: 'connected-wallet', family: 'evm', source: assetRef(args.asset),
    polymarketWallet: args.polymarketWallet, createdAt: t, updatedAt: t, action: null, needsCheck: false,
    bridgeAddress: addresses.evm, bridgeStatus: null, bridgeTxHash: null, matchedTx: null,
    baselineTxs: baseline.transactions.flatMap((tx) => [txIdentity(tx), txBaselineIdentity(tx)]),
    baselineComplete: baseline.nextCursor == null, walletReceivedPusdBase: null, lastBridgeCheckAt: t, bridgeCheckError: false, error: null,
    reviewedQuote: args.reviewedQuote, sourceAmountBase: args.amountBase.toString(), sourceTxHash: null, walletPusdBefore: before == null ? null : before.toString(),
    stage: 'awaiting-funds', perpsAmount: null, perpsTxHash: null,
  };
  await deps.ops.add(op);
  if (!await deps.ops.begin(op.id, 'source-transfer')) throw new FlowError('This transfer is already in progress or its recovery record could not be saved. No transfer was sent.', 'busy');
  try {
    assertActiveWallet(deps, args.polymarketWallet);
    if (deps.now() - args.reviewedQuote.at > QUOTE_MAX_AGE_MS) {
      throw new FlowError('Quote expired before sending. Review a new quote.', 'quote-changed');
    }
    const hash = await args.send(addresses.evm);
    deps.ops.end(op.id, { sourceTxHash: hash });
  } catch (e) {
    if (e instanceof FlowError && (e.code === 'account-mismatch' || e.code === 'quote-changed')) {
      deps.ops.end(op.id, { stage: 'failed', error: { stage: 'source-transfer', message: e.message, where: 'Nothing sent.' } });
      throw e;
    }
    if (isUserRejection(e)) {
      deps.ops.end(op.id, { stage: 'failed', error: { stage: 'source-transfer', message: 'You cancelled the transfer in your wallet. Nothing was sent.', where: 'Still in your wallet. Nothing was sent.' } });
      throw new FlowError('You cancelled the transfer in your wallet. Nothing was sent.', 'rejected');
    }
    // The wallet may have broadcast before failing: reconcile, never resend blindly.
    deps.ops.update(op.id, { action: null, needsCheck: true, error: { stage: 'source-transfer', message: e instanceof Error ? e.message : 'Transfer failed', where: 'Unknown: check your wallet on the source chain before sending again.' } });
    throw e;
  }
  return deps.ops.get(op.id) as DepositOp;
}

/** Refresh one operation from the bridge's /status. Safe to call repeatedly. */
export async function pollBridge(deps: FundingDeps, id: string): Promise<FundingOp | null> {
  const op = deps.ops.get(id);
  if (!op?.bridgeAddress) return op ?? null;
  if (op.kind === 'withdraw' && op.stage !== 'bridging') return op;
  if (op.kind === 'deposit' && !(op.stage === 'awaiting-funds' || op.stage === 'bridging')) return op;
  let status: Awaited<ReturnType<FundingDeps['bridge']['getStatus']>>;
  try {
    status = await deps.bridge.getStatus(op.bridgeAddress, { limit: 100 });
  } catch {
    // Keep the last known state and explicitly mark it stale; never translate
    // an API failure into an empty transaction list or "nothing received".
    return deps.ops.update(op.id, { bridgeCheckError: true });
  }
  const { transactions } = status;
  const tx = matchBridgeTx(op, transactions, claimedBy(deps, op.id));
  if (!tx) {
    const possible = transactions.find((t) => {
      const fromChain = op.kind === 'deposit' ? op.source.chainId : '137';
      const amount = op.kind === 'deposit' ? (op.method === 'qr' ? null : op.sourceAmountBase) : op.transferAmountBase;
      const fromToken = op.kind === 'deposit' ? op.source.address : PUSD_ADDRESS;
      const toChain = op.kind === 'deposit' ? POLYGON_CHAIN_ID : op.destination.chainId;
      const toToken = op.kind === 'deposit' ? bridgeDestinationToken(op.source) : op.destination.address;
      return t.fromChainId === fromChain && t.fromTokenAddress.toLowerCase() === fromToken.toLowerCase()
        && t.toChainId === toChain && (op.kind === 'deposit'
          ? [PUSD_ADDRESS, ...(bridgeMayDeliverUsdcE(op.source) ? [USDC_E_ADDRESS] : [])].some((address) => t.toTokenAddress.toLowerCase() === address.toLowerCase())
          : t.toTokenAddress.toLowerCase() === toToken.toLowerCase())
        && !wasInBridgeBaseline(op, t)
        && (!amount || amount === t.fromAmountBaseUnit);
    });
    return deps.ops.update(op.id, {
      lastBridgeCheckAt: deps.now(), bridgeCheckError: false,
      ...(op.stage === 'awaiting-funds' && !possible ? { bridgeStatus: null } : {}),
      ...(possible ? { bridgeStatus: possible.status } : {}),
    });
  }
  if (tx.status === 'COMPLETED' && !tx.txHash) {
    return deps.ops.update(id, {bridgeStatus:tx.status, bridgeCheckError:true, lastBridgeCheckAt:deps.now()});
  }
  const hasStableBridgeIdentity = !!tx.txHash || tx.createdTimeMs != null;
  const patch: Partial<FundingOp> = {
    bridgeStatus: tx.status, matchedTx: hasStableBridgeIdentity ? txIdentity(tx) : null,
    bridgeTxHash: tx.txHash, needsCheck: false, lastBridgeCheckAt: deps.now(), bridgeCheckError: false,
  };
  if (op.kind === 'deposit') {
    let stage = depositStageFromBridge(op.stage, tx.status);
    let verifiedAmount: bigint | null = null;
    if (tx.status === 'COMPLETED' && tx.txHash) {
      try { verifiedAmount = await deps.wallet.verifyBridgeReceipt(tx.txHash, op.polymarketWallet, tx.toTokenAddress); } catch { verifiedAmount = null; }
      if (verifiedAmount == null || verifiedAmount <= BigInt(0)) {
        // Bridge completion is not treated as wallet receipt until Polygon
        // confirms the exact output-token Transfer to this operation's wallet.
        stage = op.stage === 'awaiting-funds' ? 'bridging' : op.stage;
        Object.assign(patch, { bridgeCheckError: true });
      } else if (tx.toTokenAddress.toLowerCase() === USDC_E_ADDRESS.toLowerCase()) {
        // The existing Perps adapter accepts pUSD only. Record USDC.e receipt
        // without claiming collateral or automatically signing a conversion.
        stage = 'asset-in-wallet';
        Object.assign(patch, { walletReceivedAssetBase: verifiedAmount.toString(), walletReceivedAssetAddress: tx.toTokenAddress });
      } else {
        Object.assign(patch, { walletReceivedPusdBase: verifiedAmount.toString() });
      }
    }
    Object.assign(patch, { stage, sourceAmountBase: tx.fromAmountBaseUnit });
    if (stage === 'failed') Object.assign(patch, { error: { stage: 'bridge', message: 'The bridge reported this transfer as failed.', where: 'With the bridge provider. Contact their support to recover it.' } });
  } else {
    if (tx.status === 'COMPLETED') Object.assign(patch, { stage: 'delivered' });
    if (tx.status === 'FAILED') Object.assign(patch, { stage: 'failed', error: { stage: 'bridge', message: 'The bridge reported this withdrawal as failed.', where: 'With the bridge provider. Contact their support to recover it.' } });
  }
  const latest = deps.ops.get(op.id);
  if (!latest || latest.action || latest.stage !== op.stage || latest.needsCheck ||
      claimedBy(deps, op.id).has(txIdentity(tx))) return latest ?? null;
  return deps.ops.update(op.id, patch);
}

/** Manual recovery can inspect older records, but is deliberately bounded. */
async function readBridgeHistory(deps: FundingDeps, address: string) {
  const transactions: BridgeTransaction[] = [];
  const cursors = new Set<string>();
  let cursor: string | null = null;
  for (let pageNo = 0; pageNo < 20; pageNo++) {
    const page = await deps.bridge.getStatus(address, { limit: 100, cursor });
    transactions.push(...page.transactions);
    if (!page.nextCursor) return { transactions, complete: true };
    if (cursors.has(page.nextCursor)) return { transactions, complete: false };
    cursors.add(page.nextCursor);
    cursor = page.nextCursor;
  }
  return { transactions, complete: false };
}

/** Chain settlement is not Perps credit: follow the saved transaction hash. */
export async function refreshPerpsDeposit(deps: FundingDeps, id: string): Promise<FundingOp | null> {
  const op = deps.ops.get(id);
  if (!op || op.kind !== 'deposit' || op.stage !== 'perps-pending' || !op.perpsTxHash) return op ?? null;
  const status = await deps.perps.depositStatus(op.perpsTxHash);
  if (status === 'confirmed') return deps.ops.update(id, { stage: 'credited', error: null });
  if (status === 'removed') return deps.ops.update(id, { needsCheck: true, error: { stage: 'perps-deposit', message: 'The deposit was removed by a chain reorganization. Do not deposit again until its outcome is verified.', where: 'Confirmation pending.' } });
  return op;
}

/** Polymarket-wallet pUSD that arrived since the operation started (base units), or null if unknown. */
export async function arrivedPusd(deps: FundingDeps, op: DepositOp | WithdrawOp): Promise<bigint | null> {
  if (op.walletPusdBefore == null) return null;
  const now = await deps.wallet.readPusd(op.polymarketWallet);
  const delta = now - BigInt(op.walletPusdBefore);
  return delta > BigInt(0) ? delta : BigInt(0);
}

/**
 * Second stage of a bridged deposit: wallet pUSD → Perps collateral, through
 * the existing direct-wallet deposit. Runs at most once per operation.
 */
export async function moveDepositToPerps(deps: FundingDeps, id: string, amount: number): Promise<DepositOp> {
  const op = deps.ops.get(id);
  if (!op || op.kind !== 'deposit') throw new FlowError('Deposit not found', 'invalid');
  if (op.stage !== 'in-wallet') throw new FlowError(op.stage === 'perps-pending' || op.stage === 'credited' ? 'This deposit was already sent to Perps.' : 'The bridge has not delivered this deposit yet.', 'busy');
  if (op.needsCheck) throw new FlowError('Check this operation before continuing.', 'needs-check');
  assertActiveWallet(deps, op.polymarketWallet);
  validateDepositAmount(amount);
  if (!op.walletReceivedPusdBase || toBaseUnits(String(amount), PUSD_DECIMALS) > BigInt(op.walletReceivedPusdBase)) {
    throw new FlowError('The amount exceeds the pUSD received for this verified bridge transfer.', 'insufficient');
  }
  let currentPusd: bigint;
  try { currentPusd = await deps.wallet.readPusd(op.polymarketWallet); }
  catch { throw new FlowError('Could not verify the current pUSD wallet balance. No Perps deposit was started.', 'failed'); }
  if (toBaseUnits(String(amount), PUSD_DECIMALS) > currentPusd) {
    throw new FlowError('The Polymarket wallet no longer has this much pUSD available. Refresh the balance before continuing.', 'insufficient');
  }
  const hasOtherPendingDeposit = deps.ops.all().some((other) => other.id !== id
    && other.kind === 'deposit'
    && other.polymarketWallet.toLowerCase() === op.polymarketWallet.toLowerCase()
    && (other.stage === 'perps-pending'
      || other.action?.name === 'perps-deposit'
      || (other.needsCheck && other.error?.stage === 'perps-deposit')));
  if (hasOtherPendingDeposit) {
    throw new FlowError('Another Perps deposit for this Polymarket wallet is still unresolved. Check its status before moving more funds.', 'needs-check');
  }
  assertActiveWallet(deps, op.polymarketWallet);
  deps.ops.update(id, { perpsAmount: String(amount) });
  if (!await deps.ops.begin(id, 'perps-deposit')) throw new FlowError('Could not save this Perps deposit before signing. No transfer was submitted.', 'busy');
  try {
    // Pass the account identity captured by the verified bridge operation all
    // the way to the existing direct-deposit adapter. The adapter must compare
    // it with the active secure client immediately before any wallet prompt.
    const res = await deps.perps.deposit(op.polymarketWallet, amount, op.bridgeTxHash ?? op.id);
    deps.ops.end(id, { stage: res.settled ? 'credited' : 'perps-pending', perpsAmount: String(amount), perpsTxHash: res.transactionHash });
  } catch (e) {
    if (e instanceof FundingWalletMismatchError) {
      deps.ops.end(id, { error: { stage: 'perps-deposit', message: e.message, where: 'The verified pUSD remains in the Polymarket wallet that received it.' } });
      throw new FlowError(e.message, 'account-mismatch');
    }
    if (isUserRejection(e)) {
      deps.ops.end(id, { error: { stage: 'perps-deposit', message: 'You cancelled the Perps deposit. Your pUSD is still in your Polymarket wallet.', where: 'In your Polymarket wallet as pUSD.' } });
      throw new FlowError('You cancelled the Perps deposit. Your pUSD is still in your Polymarket wallet.', 'rejected');
    }
    deps.ops.update(id, { action: null, needsCheck: true, error: { stage: 'perps-deposit', message: e instanceof Error ? e.message : 'Perps deposit failed', where: 'Probably in your Polymarket wallet. Check Activity before trying again.' } });
    throw e;
  }
  return deps.ops.get(id) as DepositOp;
}

// ---------------- Withdrawals ----------------

export interface WithdrawReview {
  polymarketWallet: string;
  destination: BridgeAsset;
  family: AddressFamily;
  recipient: string;
  amount: string;
  amountBase: bigint;
  quote: BridgeQuote;
  transferPreflight: WithdrawalPreflight;
}

export type WithdrawalPreflight =
  | { mode: 'relayed'; walletType: 'deposit-wallet' }
  | { mode: 'direct'; walletType: 'eoa'; estimatedGas: bigint; availablePol: bigint; sufficient: boolean }
  | { mode: 'unsupported'; walletType: 'proxy' | 'safe' | 'unknown'; reason: string };

/** Validate and quote an external withdrawal. Creates nothing (no /withdraw address yet). */
export async function reviewWithdraw(deps: FundingDeps, args: { polymarketWallet: string; destination: BridgeAsset; family: AddressFamily | null; recipient: string; amount: string; withdrawable: number }): Promise<WithdrawReview> {
  assertActiveWallet(deps, args.polymarketWallet);
  if (!args.family) throw new FlowError(`${args.destination.chainName} has no documented bridge address type.`, 'unsupported');
  const recipient = args.recipient.trim();
  if (!isValidAddressForFamily(args.family, recipient)) throw new FlowError(`That is not a valid ${args.destination.chainName} address.`, 'invalid');
  let amountBase: bigint;
  try { amountBase = toBaseUnits(args.amount, PUSD_DECIMALS); } catch (e) { throw new FlowError(e instanceof BridgeDataError ? e.message : 'Enter a valid amount', 'invalid'); }
  const amount = Number(args.amount);
  if (!(amount > 0)) throw new FlowError('Enter an amount greater than zero', 'invalid');
  if (!Number.isFinite(args.withdrawable) || amount > args.withdrawable) throw new FlowError(`Only $${args.withdrawable.toFixed(2)} is withdrawable right now. Open positions and pending activity reserve the rest.`, 'insufficient');
  // pUSD is the source; its USD value is taken as its face value for the minimum check.
  if (amount < args.destination.minUsd) throw new FlowError(`The bridge minimum for ${args.destination.symbol} on ${args.destination.chainName} is $${args.destination.minUsd}.`, 'below-minimum');
  const transferPreflight = await deps.wallet.withdrawalPreflight(amountBase);
  if (transferPreflight.mode === 'direct' && !transferPreflight.sufficient) {
    const needed = (Number(transferPreflight.estimatedGas) / 1e18).toFixed(6);
    const available = (Number(transferPreflight.availablePol) / 1e18).toFixed(6);
    throw new FlowError(`This transfer is estimated to need about ${needed} POL for Polygon gas; the wallet has ${available} POL. Add POL or use a supported Polymarket Deposit Wallet.`, 'insufficient');
  }
  if (transferPreflight.mode === 'unsupported') throw new FlowError(transferPreflight.reason, 'unsupported');
  const quote = await deps.bridge.getQuote({
    fromAmountBaseUnit: amountBase.toString(), fromChainId: POLYGON_CHAIN_ID, fromTokenAddress: PUSD_ADDRESS,
    recipientAddress: recipient, toChainId: args.destination.chainId, toTokenAddress: args.destination.address,
  });
  if (!quote.estToTokenBaseUnit || BigInt(quote.estToTokenBaseUnit) <= BigInt(0)) throw new FlowError('Cannot verify the destination amount. Request a new quote.', 'invalid');
  return { polymarketWallet: args.polymarketWallet, destination: args.destination, family: args.family, recipient, amount: args.amount, amountBase, quote, transferPreflight };
}

/** Stage 1 of an external withdrawal: Perps → Polymarket wallet. Then continues to stage 2. */
const startingWithdrawals = new Set<string>();

export async function executeWithdraw(deps: FundingDeps, review: WithdrawReview): Promise<WithdrawOp> {
  assertActiveWallet(deps, review.polymarketWallet);
  const key = review.polymarketWallet.toLowerCase();
  if (startingWithdrawals.has(key) || deps.ops.all().some((op) => op.polymarketWallet.toLowerCase() === key && (op.action || op.needsCheck || (op.kind === 'withdraw' && op.stage === 'perps-withdrawing')))) {
    throw new FlowError('Check the existing funding operation before starting another withdrawal.', 'busy');
  }
  if (deps.now() - review.quote.at > QUOTE_MAX_AGE_MS || review.quote.at > deps.now()) throw new FlowError('This quote expired. Review the withdrawal again.', 'quote-changed');
  if (review.transferPreflight.mode === 'unsupported') throw new FlowError(review.transferPreflight.reason, 'unsupported');
  startingWithdrawals.add(key);
  try {
  const currentPreflight = await deps.wallet.withdrawalPreflight(review.amountBase);
  if (currentPreflight.mode === 'unsupported') throw new FlowError(currentPreflight.reason, 'unsupported');
  if (currentPreflight.mode === 'direct' && !currentPreflight.sufficient) throw new FlowError('The wallet no longer has enough POL for the estimated Polygon transfer fee. Add POL before withdrawing.', 'insufficient');
  return await executeReviewedWithdraw(deps, review);
  }
  finally { startingWithdrawals.delete(key); }
}

async function executeReviewedWithdraw(deps: FundingDeps, review: WithdrawReview): Promise<WithdrawOp> {
  assertActiveWallet(deps, review.polymarketWallet);
  let before: bigint;
  try {
    // The post-withdrawal wallet balance is only safe to attribute to this
    // operation when we captured a baseline first. Do not start a signed
    // withdrawal if the read is unavailable; otherwise a later fallback could
    // mistake pre-existing pUSD for the withdrawal proceeds.
    before = await deps.wallet.readPusd(review.polymarketWallet);
  } catch {
    throw new FlowError('Could not verify your Polymarket wallet pUSD balance. No withdrawal was started. Retry when balance reads are available.', 'failed');
  }
  const t = deps.now();
  const op: WithdrawOp = {
    id: newOpId(), kind: 'withdraw', destination: assetRef(review.destination), recipient: review.recipient, amount: review.amount,
    polymarketWallet: review.polymarketWallet, createdAt: t, updatedAt: t, action: null, needsCheck: false,
    bridgeAddress: null, bridgeStatus: null, bridgeTxHash: null, matchedTx: null, error: null,
    perpsWithdrawalId: null, walletPusdBefore: before == null ? null : before.toString(),
    transferAmountBase: null, transferTxHash: null, reviewedQuote: review.quote, stage: 'perps-withdrawing',
  };
  await deps.ops.add(op);
  if (!await deps.ops.begin(op.id, 'perps-withdraw')) throw new FlowError('Could not save this withdrawal before signing. No transfer was submitted.', 'busy');
  try {
    const res = await deps.perps.withdraw(Number(review.amount), review.polymarketWallet, op.id);
    deps.ops.end(op.id, { perpsWithdrawalId: res.withdrawalId, stage: res.settled ? 'in-wallet' : 'perps-withdrawing' });
  } catch (e) {
    if (isUserRejection(e)) {
      deps.ops.end(op.id, { stage: 'failed', error: { stage: 'perps-withdraw', message: 'You cancelled the withdrawal. Nothing left your Perps account.', where: 'In your Perps account.' } });
      throw new FlowError('You cancelled the withdrawal. Nothing left your Perps account.', 'rejected');
    }
    const msg = e instanceof Error ? e.message : 'Withdrawal failed';
    // A definite Perps failure (reverted, credited back) is safe to show as failed.
    const definite = /reverted|credited back|removed/i.test(msg);
    deps.ops.update(op.id, definite
      ? { action: null, stage: 'failed', error: { stage: 'perps-withdraw', message: msg, where: 'In your Perps account.' } }
      : { action: null, needsCheck: true, error: { stage: 'perps-withdraw', message: msg, where: 'Unknown: check Activity before withdrawing again.' } });
    throw e;
  }
  const after = deps.ops.get(op.id) as WithdrawOp;
  return after.stage === 'in-wallet' ? continueWithdraw(deps, op.id) : after;
}

/** Re-check a Perps withdrawal that was still pending. */
export async function refreshPerpsWithdrawal(deps: FundingDeps, id: string): Promise<WithdrawOp> {
  const op = deps.ops.get(id) as WithdrawOp | undefined;
  if (!op || op.kind !== 'withdraw' || op.stage !== 'perps-withdrawing' || !op.perpsWithdrawalId) return op as WithdrawOp;
  const s = await deps.perps.withdrawalStatus(op.perpsWithdrawalId, op.createdAt);
  if (s === 'confirmed') return deps.ops.update(id, { stage: 'in-wallet' }) as WithdrawOp;
  if (s === 'failed' || s === 'removed') {
    return deps.ops.update(id, { stage: 'failed', error: { stage: 'perps-withdraw', message: s === 'failed' ? 'The Perps withdrawal reverted and was credited back.' : 'A chain reorganization removed the Perps withdrawal.', where: 'In your Perps account.' } }) as WithdrawOp;
  }
  return op;
}

/**
 * Stage 2 of an external withdrawal: Polymarket wallet pUSD → bridge → recipient.
 * Confirms the pUSD arrived, re-quotes, creates the /withdraw address only now,
 * and sends exactly the pUSD that arrived (never more than requested).
 */
export async function continueWithdraw(deps: FundingDeps, id: string, opts: { acceptQuote?: BridgeQuote; arrivalTimeoutMs?: number } = {}): Promise<WithdrawOp> {
  const op = deps.ops.get(id) as WithdrawOp | undefined;
  if (!op || op.kind !== 'withdraw') throw new FlowError('Withdrawal not found', 'invalid');
  assertActiveWallet(deps, op.polymarketWallet);
  if (op.stage !== 'in-wallet') throw new FlowError(op.stage === 'bridging' || op.stage === 'delivered' ? 'This withdrawal was already sent to the bridge.' : 'Perps has not confirmed this withdrawal yet.', 'busy');
  if (op.needsCheck) throw new FlowError('Check this operation before continuing.', 'needs-check');

  if (!await deps.ops.begin(id, 'bridge-transfer')) throw new FlowError('Could not save this bridge withdrawal before signing. No transfer was submitted.', 'busy');
  try {
  if (op.walletPusdBefore == null) {
    deps.ops.update(id, {
      needsCheck: true,
      error: {
        stage: 'arrival',
        message: 'The wallet balance before this withdrawal was not recorded. No transfer to the bridge was made; check the wallet and Activity before contacting support.',
        where: 'Verify the Polymarket wallet balance and Perps withdrawal in Activity.',
      },
    });
    throw new FlowError('Cannot safely continue this withdrawal because its starting wallet balance is unknown. No funds were sent to the bridge.', 'needs-check');
  }
  const transferPreflight = await deps.wallet.withdrawalPreflight(toBaseUnits(op.amount, PUSD_DECIMALS));
  if (transferPreflight.mode === 'unsupported') throw new FlowError(transferPreflight.reason, 'unsupported');
  if (transferPreflight.mode === 'direct' && !transferPreflight.sufficient) throw new FlowError('Your pUSD is in the Polymarket wallet, but it needs POL for the Polygon transfer fee. Add POL, then continue.', 'insufficient');
  const requested = toBaseUnits(op.amount, PUSD_DECIMALS);
  // Confirm the pUSD reached the Polymarket wallet before touching the bridge.
  const deadline = deps.now() + (opts.arrivalTimeoutMs ?? 60_000);
  let arrived = await arrivedPusd(deps, op);
  while ((arrived == null || arrived <= BigInt(0)) && deps.now() < deadline) {
    await deps.sleep(4000);
    arrived = await arrivedPusd(deps, op);
  }
  // A missing baseline is not evidence that the withdrawal arrived. Never use
  // the wallet's total balance as a substitute, since it can include funds the
  // user held before this operation.
  if (arrived == null) throw new FlowError('Could not verify the pUSD received from this withdrawal. No funds were sent to the bridge; refresh status before continuing.', 'needs-check');
  const amountBase = arrived < requested ? arrived : requested;
  if (amountBase <= BigInt(0)) {
    deps.ops.update(id, { error: { stage: 'arrival', message: 'Perps confirmed the withdrawal, but the pUSD has not shown up in your Polymarket wallet yet.', where: 'On its way to your Polymarket wallet.' } });
    throw new FlowError('The pUSD has not reached your Polymarket wallet yet. Try again in a minute.', 'not-arrived');
  }

  const fresh = await deps.bridge.getQuote({
    fromAmountBaseUnit: amountBase.toString(), fromChainId: POLYGON_CHAIN_ID, fromTokenAddress: PUSD_ADDRESS,
    recipientAddress: op.recipient, toChainId: op.destination.chainId, toTokenAddress: op.destination.address,
  });
  if (!fresh.estToTokenBaseUnit || BigInt(fresh.estToTokenBaseUnit) <= BigInt(0)) throw new FlowError('Cannot verify the destination amount. Funds remain in your wallet.', 'invalid');
  if (fresh.estInputUsd == null || fresh.estInputUsd < (op.destination.minUsd ?? 0)) {
    throw new FlowError('The received amount is below the current bridge minimum or could not be quoted. Funds remain in your wallet.', 'below-minimum');
  }
  const reference = opts.acceptQuote ?? op.reviewedQuote;
  if (reference && quoteWorsened(reference, fresh)) {
    deps.ops.update(id, { reviewedQuote: fresh, error: { stage: 'quote', message: 'The estimated amount received dropped since you reviewed it. Review the new quote to continue.', where: 'In your Polymarket wallet as pUSD.' } });
    throw new FlowError('The quote changed. Review the new estimate to continue.', 'quote-changed');
  }

  // Generated only now, as the docs require.
  const addressResult = await deps.bridge.createWithdrawalAddresses({
    polymarketWallet: op.polymarketWallet, toChainId: op.destination.chainId, toTokenAddress: op.destination.address, recipient: op.recipient, amountBase,
  });
  const addresses = addressResult.addresses;
  if (!addresses.evm) throw new FlowError('The bridge returned no EVM withdrawal address.', 'unsupported');
  deps.ops.update(id, { bridgeAddress: addresses.evm, reviewedQuote: fresh, transferAmountBase: amountBase.toString(), error: null });

  try {
    assertActiveWallet(deps, op.polymarketWallet);
    const hash = await deps.wallet.transferPusd(addresses.evm, amountBase, addressResult.sponsorshipGrant, op.polymarketWallet, op.perpsWithdrawalId || op.id);
    deps.ops.end(id, { transferTxHash: hash, stage: 'bridging' });
  } catch (e) {
    if (isUserRejection(e)) {
      deps.ops.end(id, { error: { stage: 'bridge-transfer', message: 'You cancelled the transfer to the bridge. Your pUSD is still in your Polymarket wallet.', where: 'In your Polymarket wallet as pUSD.' } });
      throw new FlowError('You cancelled the transfer to the bridge. Your pUSD is still in your Polymarket wallet.', 'rejected');
    }
    deps.ops.update(id, { action: null, needsCheck: true, error: { stage: 'bridge-transfer', message: e instanceof Error ? e.message : 'Transfer failed', where: 'Unknown: check whether the pUSD left your Polymarket wallet.' } });
    throw e;
  }
  return deps.ops.get(id) as WithdrawOp;
  } finally {
    if (deps.ops.get(id)?.action) deps.ops.end(id);
  }
}

// ---------------- Reconciliation after a refresh ----------------

/**
 * Resolve an operation that was mid-signature when the page went away. Looks
 * for positive evidence. Missing/indexing-delayed records never authorize a resend.
 */
export async function reconcile(deps: FundingDeps, id: string): Promise<{ op: FundingOp; found: boolean }> {
  const op = deps.ops.get(id);
  if (!op || !op.needsCheck) return { op: op as FundingOp, found: true };
  assertActiveWallet(deps, op.polymarketWallet);
  // A confirmed Perps withdrawal only proves the first leg. Once the
  // bridge handoff starts, only bridge evidence can resolve that leg.
  const step = op.kind === 'withdraw'
    ? (op.transferTxHash || op.bridgeAddress || op.stage === 'bridging' || op.stage === 'delivered'
      || op.error?.stage === 'bridge-transfer' ? 'bridge-transfer' : 'perps-withdraw')
    : (op.perpsTxHash || op.stage === 'credited' || op.stage === 'perps-pending'
      || op.error?.stage === 'perps-deposit' ? 'perps-deposit' : 'source-transfer');
  const since = op.createdAt - 60_000;

  if (op.kind === 'deposit' && step === 'perps-deposit') {
    if (op.perpsTxHash) {
      const status = await deps.perps.depositStatus(op.perpsTxHash);
      if (status === 'confirmed') return { op: deps.ops.update(id, { stage: 'credited', needsCheck: false, error: null })!, found: true };
      if (status === 'pending') return { op: deps.ops.update(id, { stage: 'perps-pending', needsCheck: false, error: null })!, found: true };
      if (status === 'removed') return { op: deps.ops.update(id, { needsCheck: true, error: { stage: 'perps-deposit', message: 'The Perps deposit was removed or cannot be confirmed. Check Perps activity before retrying.', where: 'Do not submit it again until the outcome is clear.' } })!, found: false };
      return { op, found: false };
    }
    const amountBase = toBaseUnits(op.perpsAmount ?? '0', PUSD_DECIMALS);
    const hash = amountBase > BigInt(0) ? await deps.perps.findRecentDeposit(amountBase, since) : null;
    if (hash) return { op: deps.ops.update(id, { needsCheck: false, error: null, stage: 'perps-pending', perpsTxHash: hash })!, found: true };
    return { op, found: false };
  }
  if (op.kind === 'withdraw' && step === 'perps-withdraw') {
    if (op.perpsWithdrawalId) {
      const status = await deps.perps.withdrawalStatus(op.perpsWithdrawalId, op.createdAt);
      if (status === 'confirmed') return { op: deps.ops.update(id, { stage: 'in-wallet', needsCheck: false, error: null }) as WithdrawOp, found: true };
      if (status === 'pending') return { op: deps.ops.update(id, { stage: 'perps-withdrawing', needsCheck: false, error: null }) as WithdrawOp, found: true };
      if (status === 'failed') return { op: deps.ops.update(id, { stage: 'failed', needsCheck: false, error: null }) as WithdrawOp, found: true };
      return { op, found: false };
    }
    // A same-amount withdrawal may belong to a different destination.
    return { op, found: false };
  }
  // Source transfer or pUSD transfer to the bridge: the bridge's own records are the evidence.
  if (op.bridgeAddress) {
    const { transactions } = await readBridgeHistory(deps, op.bridgeAddress);
    const tx = matchBridgeTx(op, transactions, claimedBy(deps, op.id));
    if (tx) {
      if (tx.status === 'UNKNOWN' || (tx.status === 'COMPLETED' && !tx.txHash)) return { op, found: false };
      let stage = op.kind === 'deposit' ? depositStageFromBridge(op.stage, tx.status) : tx.status === 'COMPLETED' ? 'delivered' : tx.status === 'FAILED' ? 'failed' : 'bridging';
      const patch: Partial<FundingOp> = { needsCheck: false, error: null, matchedTx: txIdentity(tx), bridgeStatus: tx.status, bridgeTxHash: tx.txHash, stage: stage as DepositOp['stage'] | WithdrawOp['stage'], lastBridgeCheckAt: deps.now(), bridgeCheckError: false };
      if (op.kind === 'deposit' && tx.status === 'COMPLETED' && tx.txHash) {
        let amount: bigint | null = null;
        try { amount = await deps.wallet.verifyBridgeReceipt(tx.txHash, op.polymarketWallet, tx.toTokenAddress); } catch { amount = null; }
        if (amount == null || amount <= BigInt(0)) {
          stage = op.stage === 'awaiting-funds' ? 'bridging' : op.stage;
          Object.assign(patch, { stage, needsCheck: true, bridgeCheckError: true });
          return { op: deps.ops.update(id, patch)!, found: true };
        }
        if (tx.toTokenAddress.toLowerCase() === USDC_E_ADDRESS.toLowerCase()) {
          stage = 'asset-in-wallet';
          Object.assign(patch, { stage, walletReceivedAssetBase: amount.toString(), walletReceivedAssetAddress: tx.toTokenAddress });
        } else Object.assign(patch, { walletReceivedPusdBase: amount.toString() });
      }
      if (claimedBy(deps, id).has(txIdentity(tx)) || !deps.ops.get(id)?.needsCheck) return {op,found:false};
      if (op.kind === 'deposit') Object.assign(patch,{sourceAmountBase:tx.fromAmountBaseUnit});
      return { op: deps.ops.update(id, patch)!, found: true };
    }
  }
  return { op, found: false };
}
