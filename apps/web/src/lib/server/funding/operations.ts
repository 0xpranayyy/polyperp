import 'server-only';

const DEPOSIT_STAGES = new Set(['awaiting-funds', 'bridging', 'in-wallet', 'asset-in-wallet', 'perps-pending', 'credited', 'failed']);
const WITHDRAW_STAGES = new Set(['perps-withdrawing', 'in-wallet', 'bridging', 'delivered', 'failed']);
const EVM = /^0x[0-9a-f]{40}$/i;
const HASH = /^0x[0-9a-f]{64}$/i;

export interface FundingOperationWrite {
  id: string;
  wallet: string;
  kind: 'deposit' | 'withdraw';
  stage: string;
  sourceChain: string | null;
  destinationChain: string | null;
  sourceAsset: string | null;
  destinationAsset: string | null;
  sourceAmountBase: string | null;
  requestedAmount: string | null;
  providerReference: string | null;
  transactionHash: string | null;
  reconciliationStatus: 'browser_reported' | 'needs_check';
  fees: Record<string, unknown>;
  failure: Record<string, unknown> | null;
  operation: Record<string, unknown>;
  clientUpdatedAt: number;
}

function object(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
function shortString(value: unknown, max: number): string | null {
  return typeof value === 'string' && value.length > 0 && value.length <= max ? value : null;
}
function baseUnits(value: unknown): string | null {
  return typeof value === 'string' && /^\d{1,78}$/.test(value) ? value : null;
}
function containsSecretKey(value: unknown, depth = 0): boolean {
  if (depth > 12) return true;
  if (Array.isArray(value)) return value.some((item) => containsSecretKey(item, depth + 1));
  const row = object(value);
  if (!row) return false;
  return Object.entries(row).some(([key, child]) => /(?:secret|private.?key|mnemonic|signature|api.?key|password)/i.test(key) || containsSecretKey(child, depth + 1));
}

/** Strictly validate browser snapshots before keeping them in the account journal. */
export function parseFundingOperation(value: unknown): FundingOperationWrite | null {
  const op = object(value);
  if (!op || containsSecretKey(op)) return null;
  const id = shortString(op.id, 80);
  const wallet = shortString(op.polymarketWallet, 42);
  const kind = op.kind;
  const stage = shortString(op.stage, 40);
  const updated = op.updatedAt;
  if (!id || !/^[a-z0-9_-]+$/i.test(id) || !wallet || !EVM.test(wallet)
    || (kind !== 'deposit' && kind !== 'withdraw') || !stage
    || !(kind === 'deposit' ? DEPOSIT_STAGES : WITHDRAW_STAGES).has(stage)
    || typeof updated !== 'number' || !Number.isFinite(updated) || updated <= 0) return null;

  const source = object(op.source);
  const destination = object(op.destination);
  const quote = object(op.reviewedQuote);
  const fees = object(quote?.fees) ?? {};
  const error = object(op.error);
  const txHash = [op.bridgeTxHash, op.sourceTxHash, op.transferTxHash, op.perpsTxHash].find((x) => typeof x === 'string' && HASH.test(x)) as string | undefined;
  const providerReference = shortString(op.perpsWithdrawalId, 160) ?? shortString(op.bridgeAddress, 128);
  const sourceAmount = baseUnits(op.sourceAmountBase) ?? baseUnits(op.transferAmountBase);
  const amount = typeof op.amount === 'string' && /^\d{1,32}(?:\.\d{1,18})?$/.test(op.amount) ? op.amount : null;
  if ((op.sourceAmountBase != null && !baseUnits(op.sourceAmountBase))
    || (op.transferAmountBase != null && !baseUnits(op.transferAmountBase))
    || (op.amount != null && amount == null)) return null;
  let json: string;
  try { json = JSON.stringify(op); } catch { return null; }
  if (json.length > 48_000) return null;

  const lifecycleStatus = stage;
  const needsCheck = op.needsCheck === true || !!op.action;
  const failure = error ? {
    stage: shortString(error.stage, 80),
    message: shortString(error.message, 500),
    where: shortString(error.where, 300),
  } : null;
  return {
    id,
    wallet: wallet.toLowerCase(),
    kind,
    stage: lifecycleStatus,
    sourceChain: shortString(source?.chainId, 32) ?? (kind === 'withdraw' ? '137' : null),
    destinationChain: shortString(destination?.chainId, 32) ?? (kind === 'deposit' ? '137' : null),
    sourceAsset: shortString(source?.address, 128) ?? (kind === 'withdraw' ? 'pUSD' : null),
    destinationAsset: shortString(destination?.address, 128) ?? (kind === 'deposit' ? 'pUSD' : null),
    sourceAmountBase: sourceAmount,
    requestedAmount: amount,
    providerReference,
    transactionHash: txHash ?? null,
    reconciliationStatus: needsCheck ? 'needs_check' : 'browser_reported',
    fees,
    failure,
    operation: JSON.parse(json) as Record<string, unknown>,
    clientUpdatedAt: Math.trunc(updated),
  };
}
