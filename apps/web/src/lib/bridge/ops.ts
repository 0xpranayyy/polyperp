/**
 * Multi-stage funding operations, persisted per Polymarket wallet so a refresh
 * or reconnect resumes tracking where it left off.
 *
 * Deposit via bridge: source asset → Polygon bridge output → wallet receipt;
 * pUSD can be moved to Perps, while other outputs stay explicitly uncredited.
 * Withdraw via bridge: Perps collateral → (withdrawFromPerps) → wallet pUSD → (transfer) → bridge → recipient
 *
 * Any step that asks for a signature records `action` BEFORE the wallet prompt
 * and clears it after. An operation reloaded with `action` still set may or may
 * not have been submitted, so it is shown as "needs a check" and reconciled
 * against the bridge / Perps records instead of being retried blindly.
 */
import { create } from 'zustand';
import { bridgeMayDeliverUsdcE, PUSD_ADDRESS, POLYGON_CHAIN_ID, USDC_E_ADDRESS, type AddressFamily } from './assets';
import type { BridgeQuote, BridgeStatus, BridgeTransaction } from './client';

export interface AssetRef { minUsd?: number; chainId: string; chainName: string; address: string; symbol: string; decimals: number }

export type DepositStage =
  | 'awaiting-funds' // bridge address shown, nothing detected yet
  | 'bridging' // bridge reports a transfer in progress
  | 'in-wallet' // bridge COMPLETED: pUSD should be in the Polymarket wallet
  | 'asset-in-wallet' // bridge delivered USDC.e; it is not Perps collateral
  | 'perps-pending' // depositToPerps sent, waiting for Perps credit
  | 'credited' // Perps confirmed the deposit — ready to trade
  | 'failed';

export type WithdrawStage =
  | 'perps-withdrawing' // withdrawFromPerps requested
  | 'in-wallet' // Perps withdrawal confirmed: pUSD in the Polymarket wallet
  | 'bridging' // pUSD sent to the bridge address
  | 'delivered' // bridge COMPLETED to the recipient
  | 'failed';

export type OpAction =
  | 'source-transfer' // connected wallet sending the source asset to the bridge
  | 'perps-deposit'
  | 'perps-withdraw'
  | 'bridge-transfer'; // Polymarket wallet sending pUSD to the withdrawal bridge address

interface OpBase {
  id: string;
  polymarketWallet: string;
  createdAt: number;
  updatedAt: number;
  /** Set while a signature/submission is in flight. */
  action: { name: OpAction; startedAt: number } | null;
  /** Reloaded with an in-flight action: must be reconciled before any retry. */
  needsCheck: boolean;
  bridgeAddress: string | null;
  bridgeStatus: BridgeStatus | null;
  /** Destination tx hash reported by the bridge once COMPLETED. */
  bridgeTxHash: string | null;
  /** Identity of the bridge transaction this operation claimed, so two operations never claim the same one. */
  matchedTx: string | null;
  /** Transactions already visible when a reusable QR address was opened. */
  baselineTxs?: string[];
  /** False/absent means the baseline was paginated and may not cover older activity. */
  baselineComplete?: boolean;
  /** Polygon pUSD amount verified from the destination receipt's Transfer logs. */
  walletReceivedPusdBase?: string | null;
  /** Verified bridge output that is not pUSD; never pass it to depositToPerps. */
  walletReceivedAssetBase?: string | null;
  walletReceivedAssetAddress?: string | null;
  /** Last time the bridge endpoint returned a successful status response. */
  lastBridgeCheckAt?: number | null;
  /** A status lookup failed; keep displaying stale/unknown instead of implying no funds arrived. */
  bridgeCheckError?: boolean;
  error: { stage: string; message: string; where: string } | null;
}

export interface DepositOp extends OpBase {
  kind: 'deposit';
  reviewedQuote?: BridgeQuote;
  method: 'qr' | 'connected-wallet';
  family: AddressFamily;
  source: AssetRef;
  /** Base units sent from the connected wallet (estimate only for QR). */
  sourceAmountBase: string | null;
  sourceTxHash: string | null;
  /** Polymarket wallet pUSD balance (base units) when the operation started, to confirm arrival. */
  walletPusdBefore: string | null;
  stage: DepositStage;
  perpsAmount: string | null;
  perpsTxHash: string | null;
}

export interface WithdrawOp extends OpBase {
  kind: 'withdraw';
  destination: AssetRef;
  recipient: string;
  /** pUSD requested from Perps, decimal string. */
  amount: string;
  perpsWithdrawalId: string | null;
  walletPusdBefore: string | null;
  /** pUSD (base units) actually sent to the bridge. */
  transferAmountBase: string | null;
  transferTxHash: string | null;
  reviewedQuote: BridgeQuote | null;
  stage: WithdrawStage;
}

export type FundingOp = DepositOp | WithdrawOp;

const KEY = 'perpsx:funding-ops:v1';
const MAX_OPS = 30;

export interface OpsStorage { get(): string | null; set(v: string): void }

const browserStorage: OpsStorage = {
  get: () => localStorage.getItem(KEY),
  set: (v) => localStorage.setItem(KEY, v),
};

export function deserialize(raw: string | null): FundingOp[] {
  if (!raw) return [];
  try {
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    return list.filter((o) => o && typeof o.id === 'string' && (o.kind === 'deposit' || o.kind === 'withdraw'))
      // Anything that was mid-signature when the page went away needs a check.
      .map((o: FundingOp) => (o.action ? { ...o, action: null, needsCheck: true, error: { stage: o.action.name, message: 'Submission was interrupted. Check its status before continuing.', where: 'Confirmation pending.' } } : o));
  } catch {
    return [];
  }
}

export const isFinished = (op: FundingOp) =>
  op.kind === 'deposit' ? op.stage === 'credited' : op.stage === 'delivered';

interface OpsState {
  ops: FundingOp[];
  loaded: boolean;
  persistenceAvailable: boolean;
  load(storage?: OpsStorage): void;
  add(op: FundingOp): void;
  update(id: string, patch: Partial<FundingOp>): FundingOp | null;
  remove(id: string): void;
  /** Atomically claim an action; false if this op already has one in flight. */
  begin(id: string, name: OpAction): boolean;
  end(id: string, patch?: Partial<FundingOp>): void;
}

let storage: OpsStorage = browserStorage;
// Never evict unresolved operations: they carry the evidence needed to avoid resends.
const persist = (ops: FundingOp[]) => {
  let completed = 0;
  storage.set(JSON.stringify(ops.filter((op) => !isFinished(op) || completed++ < MAX_OPS)));
};

export const useFundingOps = create<OpsState>((set, get) => ({
  ops: [],
  loaded: false,
  persistenceAvailable: false,
  load(s) {
    if (s) storage = s;
    try {
      const ops = deserialize(storage.get());
      persist(ops);
      set({ ops, loaded: true, persistenceAvailable: true });
    } catch {
      // Funding controls must remain disabled if recovery records cannot survive a refresh.
      set({ ops: [], loaded: true, persistenceAvailable: false });
    }
  },
  add(op) {
    const ops = [op, ...get().ops.filter((o) => o.id !== op.id)];
    // Persist before the flow can open a wallet or send a transaction.
    persist(ops);
    set({ ops, persistenceAvailable: true });
  },
  update(id, patch) {
    let next: FundingOp | null = null;
    const ops = get().ops.map((o) => {
      if (o.id !== id) return o;
      next = { ...o, ...patch, updatedAt: Date.now() } as FundingOp;
      return next;
    });
    set({ ops });
    try { persist(ops); set({ persistenceAvailable: true }); }
    catch { set({ persistenceAvailable: false }); }
    return next;
  },
  remove(id) {
    const ops = get().ops.filter((o) => o.id !== id);
    set({ ops });
    persist(ops);
  },
  begin(id, name) {
    const op = get().ops.find((o) => o.id === id);
    if (!op || op.action || op.needsCheck) return false;
    const ops = get().ops.map((o) => o.id === id ? { ...o, action: { name, startedAt: Date.now() }, error: null, updatedAt: Date.now() } as FundingOp : o);
    try { persist(ops); }
    catch { set({ persistenceAvailable: false }); return false; }
    set({ ops, persistenceAvailable: true });
    return true;
  },
  end(id, patch) {
    get().update(id, { ...patch, action: null });
  },
}));

export function newOpId() {
  try { return crypto.randomUUID(); } catch { return `op-${Date.now()}-${Math.random().toString(36).slice(2)}`; }
}

export function opsForWallet(ops: FundingOp[], wallet: string | null | undefined) {
  if (!wallet) return [];
  const w = wallet.toLowerCase();
  return ops.filter((o) => o.polymarketWallet.toLowerCase() === w);
}

// ---------- Bridge transaction matching ----------

export const txIdentity = (t: BridgeTransaction) =>
  t.txHash ?? `${t.fromChainId}:${t.fromTokenAddress.toLowerCase()}:${t.fromAmountBaseUnit}:${t.createdTimeMs ?? 'detected'}`;

/** Allow source/API clock skew, but do not impose an upper bound on a QR address left open. */
const MATCH_CLOCK_SKEW_MS = 2 * 60_000;

/** Stable fields available even while the bridge has not assigned a transaction hash. */
export const txBaselineIdentity = (t: BridgeTransaction) =>
  `${t.fromChainId}:${t.fromTokenAddress.toLowerCase()}:${t.fromAmountBaseUnit}:${t.toChainId}:${t.toTokenAddress.toLowerCase()}`;

/**
 * A route+amount fingerprint is ambiguous: later deposits can have that exact
 * same route and amount. Once the bridge supplies a creation time, use it to
 * distinguish activity before/after this operation. Without a timestamp, keep
 * an unkeyed baseline match conservative: a destination hash alone cannot tell
 * whether this is a new transfer or an old DEPOSIT_DETECTED row that advanced.
 */
export function wasInBridgeBaseline(op: FundingOp, tx: BridgeTransaction): boolean {
  const baseline = op.baselineTxs ?? [];
  if (baseline.includes(txIdentity(tx))) return true;
  return tx.createdTimeMs == null && baseline.includes(txBaselineIdentity(tx));
}

/**
 * The bridge transaction belonging to this operation, from the newest page of
 * /status. A deposit bridge address is reused for every deposit to the wallet,
 * so a match must come from the operation's source chain, start after the
 * operation, not be claimed by another operation, and — when the amount sent is
 * known — carry exactly that amount.
 */
export function matchBridgeTx(op: FundingOp, txs: BridgeTransaction[], claimedByOthers: Set<string>): BridgeTransaction | null {
  const fromChain = op.kind === 'deposit' ? op.source.chainId : '137';
  const amount = op.kind === 'deposit' ? (op.method === 'qr' ? null : op.sourceAmountBase) : op.transferAmountBase;
  const token = op.kind === 'deposit' ? op.source.address : PUSD_ADDRESS;
  const toChain = op.kind === 'deposit' ? POLYGON_CHAIN_ID : op.destination.chainId;
  const allowedOutputs = op.kind === 'deposit'
    ? [PUSD_ADDRESS, ...(bridgeMayDeliverUsdcE(op.source) ? [USDC_E_ADDRESS] : [])]
    : [op.destination.address];
  const sameToken = (a: string, b: string) => /^0x[0-9a-f]{40}$/i.test(a)
    ? a.toLowerCase() === b.toLowerCase() : a === b;
  const routeMatches = (t: BridgeTransaction) => t.fromChainId === fromChain
    && sameToken(t.fromTokenAddress, token)
    && t.toChainId === toChain
    && allowedOutputs.some((address) => sameToken(address,t.toTokenAddress))
    && (!amount || t.fromAmountBaseUnit === amount);
  if (op.matchedTx) {
    const same = txs.find((t) => txIdentity(t) === op.matchedTx && routeMatches(t));
    if (same && !claimedByOthers.has(txIdentity(same))) return same;
  }
  const candidates = txs.filter((t) =>
    routeMatches(t)
    && !wasInBridgeBaseline(op, t)
    && !claimedByOthers.has(txIdentity(t))
    // A timestamp alone is never enough: route, asset, recipient, baseline and
    // (where known) exact amount must also match. No upper limit rejects a
    // valid deposit just because its QR address remained open for a while.
    && (t.createdTimeMs != null
      ? t.createdTimeMs >= op.createdAt - MATCH_CLOCK_SKEW_MS
      : !!t.txHash || (t.status === 'DEPOSIT_DETECTED' && op.baselineComplete === true))
    && (!amount || t.fromAmountBaseUnit === amount));
  // Several matching transfers are ambiguous; never assign someone else's receipt.
  return candidates.length === 1 ? candidates[0] : null;
}

/** Deposit stage implied by the bridge status (never moves a deposit backwards). */
export function depositStageFromBridge(current: DepositStage, status: BridgeStatus): DepositStage {
  if (current === 'perps-pending' || current === 'credited') return current;
  if (status === 'UNKNOWN') return current;
  if (status === 'COMPLETED') return 'in-wallet';
  if (status === 'FAILED') return 'failed';
  return 'bridging';
}

/** Re-quote tolerance: if the fresh estimate is this much worse than the reviewed one, ask again. */
export const STALE_QUOTE_TOLERANCE = 0.01;
export const QUOTE_MAX_AGE_MS = 60_000;

export function quoteWorsened(reviewed: BridgeQuote, fresh: BridgeQuote): boolean {
  const a = reviewed.estToTokenBaseUnit && fresh.estToTokenBaseUnit
    ? Number(BigInt(fresh.estToTokenBaseUnit)) / Math.max(1, Number(BigInt(reviewed.estToTokenBaseUnit)))
    : reviewed.estOutputUsd && fresh.estOutputUsd ? fresh.estOutputUsd / reviewed.estOutputUsd : 1;
  return a < 1 - STALE_QUOTE_TOLERANCE;
}

/** Where the money is right now, in plain words, for each stage. */
export function fundsLocation(op: FundingOp): string {
  if (op.kind === 'deposit') {
    if (op.bridgeCheckError && op.bridgeStatus === 'COMPLETED' && !op.walletReceivedPusdBase) {
      return 'The bridge reports completion, but the Polygon destination-token receipt is not verified yet. Do not send again.';
    }
    if (op.bridgeCheckError) return 'Transfer status could not be refreshed. The last result may be stale; do not send again.';
    if (op.bridgeStatus && !op.matchedTx && (op.stage === 'awaiting-funds' || op.stage === 'bridging')) {
      return 'A transfer is visible, but its unique receipt is still being verified. Do not send again.';
    }
    switch (op.stage) {
      case 'awaiting-funds': return op.sourceTxHash ? `Sent from your wallet on ${op.source.chainName}; waiting for the bridge to detect it. Do not resend.` : `Waiting for ${op.source.symbol} on ${op.source.chainName}. If you have already sent it, do not send again while we check.`;
      case 'bridging': return 'With the bridge, being converted to pUSD.';
      case 'asset-in-wallet': return 'USDC.e reached your Polymarket wallet. It is not Perps collateral. Do not resend; complete the supported conversion/deposit in Polymarket Perps.';
      case 'in-wallet': return 'In your Polymarket wallet as pUSD. Move it to Perps to trade.';
      case 'perps-pending': return 'Sent from your Polymarket wallet to Perps; waiting for Perps to credit it.';
      case 'credited': return 'In your Perps account. Ready to trade.';
      case 'failed': return op.error?.where ?? 'The bridge reported a failure.';
    }
  }
  switch (op.stage) {
    case 'perps-withdrawing': return 'Leaving your Perps account; waiting for the withdrawal to confirm.';
    case 'in-wallet': return 'In your Polymarket wallet as pUSD. Not yet sent to the bridge.';
    case 'bridging': return `With the bridge, on its way to ${op.destination.symbol} on ${op.destination.chainName}.`;
    case 'delivered': return `Delivered to ${op.recipient}.`;
    case 'failed': return op.error?.where ?? 'The bridge reported a failure.';
  }
}
