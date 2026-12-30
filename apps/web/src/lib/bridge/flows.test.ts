import { beforeEach, describe, expect, it } from 'vitest';
import liveAssets from './__fixtures__/supported-assets.live-2026-10-09.json';
import liveQuote from './__fixtures__/quote.live-2026-10-09.json';
import liveStatus from './__fixtures__/status.live-2026-10-09.json';
import { bridgeDestinationToken, bridgeMayDeliverUsdcE, parseSupportedAssets, PUSD_ADDRESS, USDC_E_ADDRESS, type BridgeAddresses, type BridgeAsset } from './assets';
import { getBridgeStatus, parseQuote, parseStatus, type BridgeQuote, type BridgeTransaction, type QuoteRequest } from './client';
import {
  continueWithdraw,
  executeWithdraw,
  FlowError,
  moveDepositToPerps,
  pollBridge,
  quoteDeposit,
  reconcile,
  refreshPerpsWithdrawal,
  refreshPerpsDeposit,
  reviewWithdraw,
  sendConnectedDeposit,
  startQrDeposit,
  type FundingDeps,
} from './flows';
import { deserialize, type DepositOp, type FundingOp, type OpAction, type WithdrawOp } from './ops';
import { FundingWalletMismatchError, validateDepositAmount } from '@/lib/polymarket/funding';
import { setBetaClientStatus } from '@/lib/beta-client';

function validQuote(q: BridgeQuote, at: number) {
  return { ...q, at, estInputUsd: 25, estToTokenBaseUnit: '24980000', fees: { ...q.fees, minReceived: 24.5 } };
}

const assets = parseSupportedAssets(liveAssets);
const find = (chainId: string, symbol: string) => assets.find((a) => a.chainId === chainId && a.symbol === symbol)!;
const USDC_BASE = find('8453', 'USDC');
const USDC_POLYGON = find('137', 'USDC');
const USDC_SOL = find('1151111081099710', 'USDC');
const USDT_TRON = find('728126428', 'USDT');

const WALLET = '0x56687bf447db6ffa42ffe2204a05edaa20f55839';
const ADDRS: BridgeAddresses = {
  evm: '0x23566f8b2E82aDfCf01846E54899d110e97AC053',
  svm: 'CrvTBvzryYxBHbWu2TiQpcqD5M7Le7iBKzVmEj3f36Jb',
  btc: 'bc1q8eau83qffxcj8ht4hsjdza3lha9r3egfqysj3g',
  tron: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t',
};
const WD_ADDRS: BridgeAddresses = { evm: '0x9156dd10bea4c8d7e2d591b633d1694b1d764756', svm: ADDRS.svm };
const SOL_RECIPIENT = 'So11111111111111111111111111111111111111112';
const pusd = (n: number) => BigInt(Math.round(n * 1e6));
const rejection = () => Object.assign(new Error('User rejected the request.'), { code: 4001 });

interface Harness {
  deps: FundingDeps;
  calls: string[];
  state: {
    t: number;
    currentWallet: string;
    walletPusd: bigint;
    status: BridgeTransaction[];
    quote: BridgeQuote;
    depositResult: 'credited' | 'pending' | 'reject' | 'error';
    withdrawResult: 'confirmed' | 'pending' | 'reject' | 'reverted';
    withdrawalStatus: 'confirmed' | 'pending' | 'failed';
    transferResult: 'ok' | 'reject' | 'error';
    pusdArrivesOnWithdraw: bigint;
    recentDeposit: string | null;
    recentWithdrawal: string | null;
    statusNextCursor: string | null;
    receiptAmount: bigint | null;
    lastQuoteRequest: QuoteRequest | null;
  };
  ops: Map<string, FundingOp>;
}

function harness(): Harness {
  const calls: string[] = [];
  const ops = new Map<string, FundingOp>();
  const state: Harness['state'] = {
    t: 1_790_161_700_000,
    currentWallet: WALLET,
    walletPusd: pusd(0),
    status: [],
    quote: parseQuote(liveQuote, 1_790_161_700_000),
    depositResult: 'credited',
    withdrawResult: 'confirmed',
    withdrawalStatus: 'confirmed',
    transferResult: 'ok',
    pusdArrivesOnWithdraw: BigInt(0),
    recentDeposit: null,
    recentWithdrawal: null,
    statusNextCursor: null,
    receiptAmount: pusd(24.9),
    lastQuoteRequest: null,
  };
  const deps: FundingDeps = {
    bridge: {
      async createDepositAddresses(w) { calls.push(`deposit-addresses:${w}`); return ADDRS; },
      async createWithdrawalAddresses(r) { calls.push(`withdraw-addresses:${r.toChainId}:${r.recipient}`); return { addresses: WD_ADDRS, sponsorshipGrant: null }; },
      async getQuote(r: QuoteRequest) { state.lastQuoteRequest = r; calls.push(`quote:${r.fromChainId}->${r.toChainId}:${r.fromAmountBaseUnit}`); return { ...state.quote, at: state.t }; },
      async getStatus(a) { calls.push(`status:${a}`); return { transactions: state.status, nextCursor: state.statusNextCursor }; },
    },
    perps: {
      currentWallet() { return state.currentWallet; },
      async deposit(polymarketWallet, amount) {
        calls.push(`perps-deposit:${polymarketWallet}:${amount}`);
        validateDepositAmount(amount); // the real 10 pUSD Perps minimum
        if (state.depositResult === 'reject') throw rejection();
        if (state.depositResult === 'error') throw new Error('relayer timeout');
        state.walletPusd -= pusd(amount);
        return { settled: state.depositResult === 'credited', transactionHash: '0xdeposit' };
      },
      async withdraw(amount, expectedWallet) {
        calls.push(`perps-withdraw:${amount}:${expectedWallet}`);
        if (state.withdrawResult === 'reject') throw rejection();
        if (state.withdrawResult === 'reverted') throw new Error('The withdrawal could not be executed on-chain and was reverted. The amount was credited back to your Perps account.');
        state.walletPusd += state.pusdArrivesOnWithdraw;
        return { settled: state.withdrawResult === 'confirmed', withdrawalId: '42' };
      },
      async depositStatus() { return 'confirmed'; },
      async withdrawalStatus() { return state.withdrawalStatus; },
      async findRecentDeposit() { return state.recentDeposit; },
      async findRecentWithdrawal() { return state.recentWithdrawal; },
    },
    wallet: {
      async readPusd() { return state.walletPusd; },
      async verifyBridgeReceipt(_hash, _wallet, tokenAddress) {
        calls.push(`verify-receipt:${tokenAddress ?? PUSD_ADDRESS}`);
        return state.receiptAmount;
      },
      async withdrawalPreflight() { return { mode: 'relayed', walletType: 'deposit-wallet' }; },
      async transferPusd(to, amount, _grant, expectedWallet) {
        if (state.currentWallet.toLowerCase() !== expectedWallet.toLowerCase()) throw new Error('wrong active wallet');
        calls.push(`transfer:${to}:${amount}`);
        if (state.transferResult === 'reject') throw rejection();
        if (state.transferResult === 'error') throw new Error('network error after broadcast');
        state.walletPusd -= amount;
        return '0xtransfer';
      },
    },
    ops: {
      get: (id) => ops.get(id),
      all: () => [...ops.values()],
      add: async (op) => { ops.set(op.id, op); },
      update: (id, patch) => { const o = ops.get(id); if (!o) return null; const n = { ...o, ...patch, updatedAt: state.t } as FundingOp; ops.set(id, n); return n; },
      begin: async (id, name: OpAction) => { const o = ops.get(id); if (!o || o.action || o.needsCheck) return false; ops.set(id, { ...o, action: { name, startedAt: state.t }, error: null }); return true; },
      end: (id, patch) => { const o = ops.get(id); if (o) ops.set(id, { ...o, ...patch, action: null } as FundingOp); },
    },
    now: () => state.t,
    sleep: async (ms) => { state.t += ms; },
  };
  return { deps, calls, state, ops };
}

const tx = (over: Partial<BridgeTransaction>): BridgeTransaction => ({
  fromChainId: '8453', fromTokenAddress: USDC_BASE.address, fromAmountBaseUnit: '25000000', toChainId: '137',
  toTokenAddress: PUSD_ADDRESS, status: 'PROCESSING', txHash: null, createdTimeMs: null, ...over,
});

import { FundingOrchestrator } from './orchestrator';
let h: Harness;
beforeEach(() => {
  // These flow tests model an already-authorized beta user. Access gating is
  // exercised separately by beta-client and server authorization tests.
  setBetaClientStatus('active');
  h = harness();
});

describe('deposit from another wallet or exchange (QR)', () => {
  it('keeps completed transfers without a destination hash uncredited',async()=>{
    const op = await startQrDeposit(h.deps,{polymarketWallet:WALLET,asset:USDC_BASE,family:'evm'});
    h.state.status=[tx({status:'COMPLETED',createdTimeMs:h.state.t})];
    expect(await pollBridge(h.deps,op.id)).toMatchObject({stage:'awaiting-funds',bridgeCheckError:true});
  });
  it('matches a different exchange amount, deduplicates reads and waits for explicit approval',async()=>{
    const op = await startQrDeposit(h.deps,{polymarketWallet:WALLET,asset:USDC_BASE,family:'evm'});
    h.deps.ops.update(op.id,{sourceAmountBase:'26000000'});
    h.state.status=[tx({status:'COMPLETED',txHash:'0xdest',createdTimeMs:h.state.t})];
    const tracker=new FundingOrchestrator(h.deps);
    h.calls.length=0;
    await Promise.all([tracker.refresh(op),tracker.refresh(op)]);
    expect(h.calls.filter(call=>call.startsWith('status:'))).toHaveLength(1);
    expect(h.ops.get(op.id)).toMatchObject({stage:'in-wallet',sourceAmountBase:'25000000',walletReceivedPusdBase:'24900000'});
    expect(h.calls.some(call=>call.startsWith('perps-deposit:'))).toBe(false);
  });
  it('creates bridge addresses for the Polymarket wallet and picks the chain family', async () => {
    const sol = await startQrDeposit(h.deps, { polymarketWallet: WALLET, asset: USDC_SOL, family: 'svm' });
    expect(sol.bridgeAddress).toBe(ADDRS.svm);
    expect(h.calls).toContain(`deposit-addresses:${WALLET}`);
    const tron = await startQrDeposit(h.deps, { polymarketWallet: WALLET, asset: USDT_TRON, family: 'tron' });
    expect(tron.bridgeAddress).toBe(ADDRS.tron);
  });

  it('reuses the open operation for the same asset instead of stacking duplicates', async () => {
    const a = await startQrDeposit(h.deps, { polymarketWallet: WALLET, asset: USDC_BASE, family: 'evm' });
    const b = await startQrDeposit(h.deps, { polymarketWallet: WALLET, asset: USDC_BASE, family: 'evm' });
    expect(b.id).toBe(a.id);
    expect(h.ops.size).toBe(1);
  });

  it('follows the bridge from detection to the wallet, then to Perps exactly once', async () => {
    const op = await startQrDeposit(h.deps, { polymarketWallet: WALLET, asset: USDC_BASE, family: 'evm' });
    h.state.status = [tx({ status: 'DEPOSIT_DETECTED', createdTimeMs: h.state.t })];
    expect((await pollBridge(h.deps, op.id) as DepositOp).stage).toBe('bridging');
    h.state.status = [tx({ status: 'COMPLETED', txHash: '0xdest', createdTimeMs: h.state.t + 1000 })];
    h.state.walletPusd = pusd(24.9);
    const done = await pollBridge(h.deps, op.id) as DepositOp;
    expect(done.stage).toBe('in-wallet');
    expect(done.bridgeTxHash).toBe('0xdest');

    const credited = await moveDepositToPerps(h.deps, op.id, 24.9);
    expect(credited.stage).toBe('credited');
    expect(h.calls).toContain(`perps-deposit:${WALLET}:24.9`);
    await expect(moveDepositToPerps(h.deps, op.id, 24.9)).rejects.toMatchObject({ code: 'busy' });
    expect(h.calls.filter((c) => c.startsWith('perps-deposit'))).toHaveLength(1);
  });

  it('tracks a newly detected QR transfer without timestamp or tx hash when the baseline is complete', async () => {
    const op = await startQrDeposit(h.deps, { polymarketWallet: WALLET, asset: USDC_BASE, family: 'evm' });
    h.state.status = [tx({ status: 'DEPOSIT_DETECTED' })];
    const polled = await pollBridge(h.deps, op.id) as DepositOp;
    expect(polled.stage).toBe('bridging');
    expect(polled.bridgeStatus).toBe('DEPOSIT_DETECTED');
    expect(polled.matchedTx).toBeNull(); // no unique transaction identity yet
    h.state.status = [tx({ status: 'PROCESSING', createdTimeMs: h.state.t + 20_000 })];
    const keyed = await pollBridge(h.deps, op.id) as DepositOp;
    expect(keyed.matchedTx).not.toBeNull();
  });

  it('does not mistake a pre-existing detection that later completes for a new deposit', async () => {
    h.state.status = [tx({ status: 'DEPOSIT_DETECTED' })];
    const op = await startQrDeposit(h.deps, { polymarketWallet: WALLET, asset: USDC_BASE, family: 'evm' });
    // Once the bridge exposes its timestamp, this is demonstrably older than
    // the new operation and must remain excluded even though its status changed.
    h.state.status = [tx({ status: 'COMPLETED', txHash: '0xold-transfer', createdTimeMs: h.state.t - 5 * 60_000 })];
    const polled = await pollBridge(h.deps, op.id) as DepositOp;
    expect(polled.stage).toBe('awaiting-funds');
    expect(polled.walletReceivedPusdBase).toBeNull();
  });

  it('does not auto-attribute a baseline detection that gains a tx hash but still has no creation time', async () => {
    h.state.status = [tx({
      fromChainId: '137', fromTokenAddress: USDC_POLYGON.address,
      status: 'DEPOSIT_DETECTED',
    })];
    const op = await startQrDeposit(h.deps, { polymarketWallet: WALLET, asset: USDC_POLYGON, family: 'evm' });
    h.state.status = [tx({
      fromChainId: '137', fromTokenAddress: USDC_POLYGON.address,
      status: 'COMPLETED', txHash: '0xambiguous-old-row',
    })];

    const polled = await pollBridge(h.deps, op.id) as DepositOp;
    expect(polled.stage).toBe('awaiting-funds');
    expect(polled.walletReceivedPusdBase).toBeNull();
  });

  it('recognizes a new Polygon USDC deposit when an older deposit had the same route and amount', async () => {
    const prior = tx({
      fromChainId: '137', fromTokenAddress: USDC_POLYGON.address,
      status: 'COMPLETED', txHash: '0xprior-deposit', createdTimeMs: h.state.t - 5 * 60_000,
    });
    h.state.status = [prior];
    const op = await startQrDeposit(h.deps, { polymarketWallet: WALLET, asset: USDC_POLYGON, family: 'evm' });

    // Same source, token, and amount; only the bridge's stable identity and
    // timestamp distinguish this valid new transfer from the baseline record.
    h.state.status = [tx({
      fromChainId: '137', fromTokenAddress: USDC_POLYGON.address,
      status: 'COMPLETED', txHash: '0xnew-deposit', createdTimeMs: h.state.t + 1_000,
    })];
    h.state.walletPusd = pusd(25);

    const recovered = await pollBridge(h.deps, op.id) as DepositOp;
    expect(recovered.stage).toBe('in-wallet');
    expect(recovered.bridgeTxHash).toBe('0xnew-deposit');
    expect(recovered.walletReceivedPusdBase).toBe(pusd(24.9).toString());
  });

  it('does not attribute an unkeyed detection when history baseline is incomplete', async () => {
    h.state.statusNextCursor = 'older-page';
    const op = await startQrDeposit(h.deps, { polymarketWallet: WALLET, asset: USDC_BASE, family: 'evm' });
    expect(op.baselineComplete).toBe(false);
    h.state.status = [tx({ status: 'DEPOSIT_DETECTED' })];
    const polled = await pollBridge(h.deps, op.id) as DepositOp;
    expect(polled.stage).toBe('awaiting-funds');
    expect(polled.bridgeStatus).toBe('DEPOSIT_DETECTED');
  });

  it('keeps a bridge COMPLETED result pending until the Polygon receipt verifies pUSD to the mapped wallet', async () => {
    const op = await startQrDeposit(h.deps, { polymarketWallet: WALLET, asset: USDC_BASE, family: 'evm' });
    h.state.status = [tx({ status: 'COMPLETED', txHash: '0xdest', createdTimeMs: h.state.t + 1 })];
    h.state.receiptAmount = null;
    const pending = await pollBridge(h.deps, op.id) as DepositOp;
    expect(pending.stage).toBe('bridging');
    expect(pending.bridgeCheckError).toBe(true);
    expect(pending.walletReceivedPusdBase).toBeNull();
    await expect(moveDepositToPerps(h.deps, op.id, 10)).rejects.toThrow(/not delivered/i);
  });

  it('tracks a completed Base USDC bridge that delivers verified USDC.e without calling it Perps collateral', async () => {
    const op = await startQrDeposit(h.deps, { polymarketWallet: WALLET, asset: USDC_BASE, family: 'evm' });
    expect(bridgeDestinationToken(USDC_BASE)).toBe(PUSD_ADDRESS);
    expect(bridgeMayDeliverUsdcE(USDC_BASE)).toBe(true);
    h.state.status = [tx({
      toTokenAddress: USDC_E_ADDRESS,
      fromAmountBaseUnit: '11000000',
      status: 'COMPLETED',
      txHash: '0x77514d82f82b43ec228e8fab2dfccdd28c5f19749dde15f0a4a568688e394722',
      createdTimeMs: h.state.t + 1_000,
    })];
    h.state.receiptAmount = pusd(11);

    const received = await pollBridge(h.deps, op.id) as DepositOp;
    expect(received.stage).toBe('asset-in-wallet');
    expect(received.walletReceivedAssetBase).toBe(pusd(11).toString());
    expect(received.walletReceivedAssetAddress).toBe(USDC_E_ADDRESS);
    expect(received.walletReceivedPusdBase).toBeNull();
    expect(h.calls).toContain(`verify-receipt:${USDC_E_ADDRESS}`);
    await expect(moveDepositToPerps(h.deps, op.id, 11)).rejects.toThrow(/not delivered/i);
    expect(h.calls.some((call) => call.startsWith('perps-deposit:'))).toBe(false);
  });

  it('does not attribute an unknown bridge output token to an explicit USDC route', async () => {
    const op = await startQrDeposit(h.deps, { polymarketWallet: WALLET, asset: USDC_BASE, family: 'evm' });
    h.state.status = [tx({
      toTokenAddress: '0x0000000000000000000000000000000000000001',
      status: 'COMPLETED', txHash: '0xunknown-output', createdTimeMs: h.state.t + 1_000,
    })];
    const unchanged = await pollBridge(h.deps, op.id) as DepositOp;
    expect(unchanged.stage).toBe('awaiting-funds');
    expect(unchanged.walletReceivedAssetBase).toBeUndefined();
  });

  it('does not reject a valid QR transfer merely because the address was open over ten minutes', async () => {
    const op = await startQrDeposit(h.deps, { polymarketWallet: WALLET, asset: USDC_BASE, family: 'evm' });
    h.state.status = [tx({ status: 'PROCESSING', createdTimeMs: h.state.t + 11 * 60_000 })];
    expect((await pollBridge(h.deps, op.id) as DepositOp).stage).toBe('bridging');
  });

  it('marks bridge status stale on API failure instead of implying no funds arrived', async () => {
    const op = await startQrDeposit(h.deps, { polymarketWallet: WALLET, asset: USDC_BASE, family: 'evm' });
    h.deps.bridge.getStatus = async () => { throw new Error('503'); };
    const stale = await pollBridge(h.deps, op.id) as DepositOp;
    expect(stale.bridgeCheckError).toBe(true);
    expect(stale.stage).toBe('awaiting-funds');
  });

  it('marks a bridge FAILED as failed and says where the funds are', async () => {
    const op = await startQrDeposit(h.deps, { polymarketWallet: WALLET, asset: USDC_BASE, family: 'evm' });
    h.state.status = [tx({ status: 'FAILED', createdTimeMs: h.state.t })];
    const failed = await pollBridge(h.deps, op.id) as DepositOp;
    expect(failed.stage).toBe('failed');
    expect(failed.error?.where).toMatch(/bridge provider/);
  });

  it('ignores older transfers and transfers already claimed by another operation (live status fixture)', async () => {
    const live = parseStatus(liveStatus).transactions;
    const op = await startQrDeposit(h.deps, { polymarketWallet: WALLET, asset: USDC_BASE, family: 'evm' });
    h.state.status = live; // all Polygon/Arbitrum, none from Base
    expect((await pollBridge(h.deps, op.id) as DepositOp).stage).toBe('awaiting-funds');
  });
});

describe('bridge status API pagination', () => {
  it('sends the opaque cursor URL-encoded and preserves the next cursor', async () => {
    let requested = '';
    const response = await getBridgeStatus(ADDRS.evm!, {
      limit: 100,
      cursor: 'opaque+/cursor=',
      fetcher: async (url) => {
        requested = url;
        return new Response(JSON.stringify({ transactions: [], nextCursor: 'next' }), { status: 200 });
      },
    });
    const parsed = new URL(requested);
    expect(parsed.searchParams.get('cursor')).toBe('opaque+/cursor=');
    expect(parsed.searchParams.get('limit')).toBe('100');
    expect(response.nextCursor).toBe('next');
  });
});

describe('bridge minimum versus Perps minimum', () => {
  it('blocks a bridge deposit above the bridge minimum but below the 10 pUSD Perps minimum', async () => {
    h.state.quote = { ...h.state.quote, estInputUsd: 5 };
    await expect(quoteDeposit(h.deps, { polymarketWallet: WALLET, asset: USDC_BASE, amount: '5' })).rejects.toMatchObject({ code: 'below-minimum' });
    expect(h.state.lastQuoteRequest).toMatchObject({
      recipientAddress: WALLET,
      toChainId: '137',
      toTokenAddress: PUSD_ADDRESS,
    });
  });

  it('rejects an amount below the bridge minimum (USD)', async () => {
    h.state.quote = { ...h.state.quote, estInputUsd: 1.5 };
    await expect(quoteDeposit(h.deps, { polymarketWallet: WALLET, asset: USDC_BASE, amount: '1.5' })).rejects.toMatchObject({ code: 'below-minimum' });
  });

  it('enforces the Perps minimum at stage 2 and leaves the pUSD in the wallet', async () => {
    const op = await startQrDeposit(h.deps, { polymarketWallet: WALLET, asset: USDC_BASE, family: 'evm' });
    h.ops.set(op.id, { ...h.ops.get(op.id)!, stage: 'in-wallet' } as DepositOp);
    await expect(moveDepositToPerps(h.deps, op.id, 5)).rejects.toThrow(/10 pUSD/i);
    expect((h.ops.get(op.id) as DepositOp).stage).toBe('in-wallet');
  });
});

describe('deposit from the connected wallet', () => {
  it('stops before bridge address generation if the active Polymarket account changed', async () => {
    h.state.currentWallet = '0x' + 'a'.repeat(40);
    await expect(sendConnectedDeposit(h.deps, { reviewedQuote: validQuote(h.state.quote, h.state.t), polymarketWallet: WALLET, asset: USDC_BASE, amountBase: pusd(20), send: async () => '0xsend' }))
      .rejects.toMatchObject({ code: 'account-mismatch' });
    expect(h.calls.some((c) => c.startsWith('deposit-addresses:'))).toBe(false);
  });

  it('runs a failed read-only preflight before persisting an operation or asking the wallet to sign', async () => {
    let signed = false;
    await expect(sendConnectedDeposit(h.deps, { reviewedQuote: validQuote(h.state.quote, h.state.t),
      polymarketWallet: WALLET,
      asset: USDC_BASE,
      amountBase: BigInt(25_000_000),
      preflight: async () => { throw new Error('Insufficient USDC balance'); },
      send: async () => { signed = true; return '0xsource'; },
    })).rejects.toThrow('Insufficient USDC balance');
    expect(signed).toBe(false);
    expect(h.ops.size).toBe(0);
  });

  it('records the send, then matches the bridge transfer by exact amount', async () => {
    const op = await sendConnectedDeposit(h.deps, { reviewedQuote: validQuote(h.state.quote, h.state.t), polymarketWallet: WALLET, asset: USDC_BASE, amountBase: BigInt(25_000_000), send: async () => '0xsource' });
    expect(op.sourceTxHash).toBe('0xsource');
    expect(op.bridgeAddress).toBe(ADDRS.evm);
    h.state.status = [tx({ fromAmountBaseUnit: '99000000', status: 'COMPLETED', createdTimeMs: h.state.t }), tx({ status: 'PROCESSING', createdTimeMs: h.state.t })];
    const polled = await pollBridge(h.deps, op.id) as DepositOp;
    expect(polled.stage).toBe('bridging'); // the 99 USDC transfer is someone else's
  });

  it('a rejected signature fails cleanly with nothing sent', async () => {
    await expect(sendConnectedDeposit(h.deps, { reviewedQuote: validQuote(h.state.quote, h.state.t), polymarketWallet: WALLET, asset: USDC_BASE, amountBase: BigInt(1), send: async () => { throw rejection(); } }))
      .rejects.toMatchObject({ code: 'rejected' });
    const op = [...h.ops.values()][0] as DepositOp;
    expect(op.stage).toBe('failed');
    expect(op.needsCheck).toBe(false);
  });

  it('an ambiguous failure requires a check before any resend', async () => {
    await expect(sendConnectedDeposit(h.deps, { reviewedQuote: validQuote(h.state.quote, h.state.t), polymarketWallet: WALLET, asset: USDC_BASE, amountBase: BigInt(25_000_000), send: async () => { throw new Error('timeout'); } })).rejects.toThrow('timeout');
    const op = [...h.ops.values()][0] as DepositOp;
    expect(op.needsCheck).toBe(true);
    expect(await h.deps.ops.begin(op.id, 'source-transfer')).toBe(false);
    // The bridge saw it after all: reconcile finds it and resumes tracking.
    h.state.status = [tx({ status: 'PROCESSING', createdTimeMs: h.state.t })];
    const { found, op: after } = await reconcile(h.deps, op.id);
    expect(found).toBe(true);
    expect((after as DepositOp).stage).toBe('bridging');
  });
});

describe('withdraw to an external chain', () => {
  const review = () => reviewWithdraw(h.deps, { polymarketWallet: WALLET, destination: USDC_SOL, family: 'svm', recipient: SOL_RECIPIENT, amount: '25', withdrawable: 100 });

  it('requires the same active Polymarket account at review and immediately before withdrawing', async () => {
    h.state.currentWallet = '0x' + 'a'.repeat(40);
    await expect(review()).rejects.toMatchObject({ code: 'account-mismatch' });
    expect(h.calls.some((c) => c.startsWith('quote:'))).toBe(false);

    h.state.currentWallet = WALLET;
    const r = await review();
    h.state.currentWallet = '0x' + 'b'.repeat(40);
    await expect(executeWithdraw(h.deps, r)).rejects.toMatchObject({ code: 'account-mismatch' });
    expect(h.calls.some((c) => c.startsWith('perps-withdraw:'))).toBe(false);
  });

  it('validates recipient, withdrawable limit, bridge minimum and family before quoting', async () => {
    await expect(reviewWithdraw(h.deps, { polymarketWallet: WALLET, destination: USDC_SOL, family: 'svm', recipient: '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045', amount: '25', withdrawable: 100 }))
      .rejects.toMatchObject({ code: 'invalid' });
    await expect(reviewWithdraw(h.deps, { polymarketWallet: WALLET, destination: USDC_SOL, family: 'svm', recipient: SOL_RECIPIENT, amount: '150', withdrawable: 100 }))
      .rejects.toMatchObject({ code: 'insufficient' });
    await expect(reviewWithdraw(h.deps, { polymarketWallet: WALLET, destination: USDC_SOL, family: 'svm', recipient: SOL_RECIPIENT, amount: '1', withdrawable: 100 }))
      .rejects.toMatchObject({ code: 'below-minimum' });
    await expect(reviewWithdraw(h.deps, { polymarketWallet: WALLET, destination: USDC_SOL, family: null, recipient: SOL_RECIPIENT, amount: '25', withdrawable: 100 }))
      .rejects.toMatchObject({ code: 'unsupported' });
    expect(h.calls.some((c) => c.startsWith('withdraw-addresses'))).toBe(false);
  });

  it('reviewing creates no withdrawal address (docs: do not pre-generate)', async () => {
    const r = await review();
    expect(r.quote.estToTokenBaseUnit).toBe('9998226');
    expect(h.calls.some((c) => c.startsWith('withdraw-addresses'))).toBe(false);
  });

  it('blocks an EOA review before Perps withdrawal when the estimated Polygon fee exceeds POL balance', async () => {
    h.deps.wallet.withdrawalPreflight = async () => ({ mode: 'direct', walletType: 'eoa', estimatedGas: BigInt(2), availablePol: BigInt(1), sufficient: false });
    await expect(review()).rejects.toMatchObject({ code: 'insufficient' });
    expect(h.calls.some((c) => c.startsWith('perps-withdraw'))).toBe(false);
  });

  it('keeps a direct EOA gas estimate and balance in the review data', async () => {
    h.deps.wallet.withdrawalPreflight = async () => ({ mode: 'direct', walletType: 'eoa', estimatedGas: BigInt(2), availablePol: BigInt(3), sufficient: true });
    const result = await review();
    expect(result.transferPreflight).toMatchObject({ mode: 'direct', sufficient: true, estimatedGas: BigInt(2), availablePol: BigInt(3) });
  });

  it('runs both stages and sends Polygon pUSD to the EVM bridge address even for a Solana destination', async () => {
    h.state.pusdArrivesOnWithdraw = pusd(25);
    const op = await executeWithdraw(h.deps, await review());
    expect(op.stage).toBe('bridging');
    expect(op.bridgeAddress).toBe(WD_ADDRS.evm);
    expect(h.calls).toContain(`transfer:${WD_ADDRS.evm}:${pusd(25)}`);
    // Order: Perps withdraw → (arrival) → fresh quote → /withdraw → transfer.
    const order = h.calls.filter((c) => /^(perps-withdraw|quote|withdraw-addresses|transfer)/.test(c)).map((c) => c.split(':')[0]);
    expect(order).toEqual(['quote', 'perps-withdraw', 'quote', 'withdraw-addresses', 'transfer']);

    h.state.status = [tx({ fromChainId: '137', fromTokenAddress: PUSD_ADDRESS, fromAmountBaseUnit: String(pusd(25)), toChainId: USDC_SOL.chainId, toTokenAddress: USDC_SOL.address, status: 'COMPLETED', txHash: '5sol', createdTimeMs: h.state.t })];
    const delivered = await pollBridge(h.deps, op.id) as WithdrawOp;
    expect(delivered.stage).toBe('delivered');
    expect(delivered.bridgeTxHash).toBe('5sol');
  });

  it('keeps a restored bridge withdrawal locked even when its Perps leg settled', async () => {
    h.state.pusdArrivesOnWithdraw = pusd(25);
    const op = await executeWithdraw(h.deps, await review());
    h.deps.ops.update(op.id, { stage: 'delivered', needsCheck: true, error: { stage: 'perps-withdraw', message: '', where: '' } });
    expect((await reconcile(h.deps, op.id)).found).toBe(false);
    await expect(continueWithdraw(h.deps, op.id)).rejects.toThrow();
    expect(h.calls.filter(c => c.startsWith('transfer:'))).toHaveLength(1);
  });

  it('sends only the pUSD that actually arrived when a fee was deducted', async () => {
    h.state.pusdArrivesOnWithdraw = pusd(24.95);
    await executeWithdraw(h.deps, await review());
    expect(h.calls).toContain(`transfer:${WD_ADDRS.evm}:${pusd(24.95)}`);
  });

  it('never sends more than requested even if the wallet held other pUSD', async () => {
    h.state.walletPusd = pusd(500);
    h.state.pusdArrivesOnWithdraw = pusd(25);
    await executeWithdraw(h.deps, await review());
    expect(h.calls).toContain(`transfer:${WD_ADDRS.evm}:${pusd(25)}`);
  });

  it('stops before generating an address when the fresh quote is materially worse', async () => {
    h.state.pusdArrivesOnWithdraw = pusd(25);
    const r = await review();
    h.state.quote = { ...h.state.quote, estToTokenBaseUnit: '9000000' }; // 10% worse
    await expect(executeWithdraw(h.deps, r)).rejects.toMatchObject({ code: 'quote-changed' });
    const op = [...h.ops.values()][0] as WithdrawOp;
    expect(op.stage).toBe('in-wallet');
    expect(h.calls.some((c) => c.startsWith('withdraw-addresses'))).toBe(false);
    // The user accepts the new quote: it proceeds.
    const after = await continueWithdraw(h.deps, op.id, { acceptQuote: h.state.quote });
    expect(after.stage).toBe('bridging');
  });

  it('a rejected bridge transfer leaves the pUSD in the wallet with a targeted retry', async () => {
    h.state.pusdArrivesOnWithdraw = pusd(25);
    h.state.transferResult = 'reject';
    await expect(executeWithdraw(h.deps, await review())).rejects.toMatchObject({ code: 'rejected' });
    const op = [...h.ops.values()][0] as WithdrawOp;
    expect(op.stage).toBe('in-wallet');
    expect(op.error?.where).toMatch(/Polymarket wallet/);
    h.state.transferResult = 'ok';
    expect((await continueWithdraw(h.deps, op.id)).stage).toBe('bridging');
    expect(h.calls.filter((c) => c.startsWith('perps-withdraw'))).toHaveLength(1);
  });

  it('waits for the pUSD to arrive and reports when it has not', async () => {
    h.state.pusdArrivesOnWithdraw = BigInt(0);
    await expect(executeWithdraw(h.deps, await review())).rejects.toMatchObject({ code: 'not-arrived' });
    expect(h.calls.some((c) => c.startsWith('transfer'))).toBe(false);
  });

  it('does not start a Perps withdrawal when the pre-withdrawal wallet balance cannot be read', async () => {
    h.deps.wallet.readPusd = async () => { throw new Error('Polygon RPC unavailable'); };
    await expect(executeWithdraw(h.deps, await review())).rejects.toMatchObject({ code: 'failed' });
    expect(h.calls.some((c) => c.startsWith('perps-withdraw'))).toBe(false);
    expect(h.ops.size).toBe(0);
  });

  it('never treats pre-existing wallet pUSD as proceeds for a legacy withdrawal without a baseline', async () => {
    h.state.withdrawResult = 'pending';
    const pending = await executeWithdraw(h.deps, await review());
    const legacy = { ...pending, stage: 'in-wallet', walletPusdBefore: null } as WithdrawOp;
    h.ops.set(legacy.id, legacy);
    h.state.walletPusd = pusd(500);

    await expect(continueWithdraw(h.deps, legacy.id)).rejects.toMatchObject({ code: 'needs-check' });
    expect(h.calls.some((c) => c.startsWith('withdraw-addresses'))).toBe(false);
    expect(h.calls.some((c) => c.startsWith('transfer'))).toBe(false);
    expect(h.ops.get(legacy.id)?.needsCheck).toBe(true);
  });

  it('a reverted Perps withdrawal is shown as failed with funds still in Perps', async () => {
    h.state.withdrawResult = 'reverted';
    await expect(executeWithdraw(h.deps, await review())).rejects.toThrow(/reverted/);
    const op = [...h.ops.values()][0] as WithdrawOp;
    expect(op.stage).toBe('failed');
    expect(op.error?.where).toBe('In your Perps account.');
  });

  it('a pending Perps withdrawal resumes once Perps confirms it', async () => {
    h.state.withdrawResult = 'pending';
    const op = await executeWithdraw(h.deps, await review());
    expect(op.stage).toBe('perps-withdrawing');
    expect((await refreshPerpsWithdrawal(h.deps, op.id)).stage).toBe('in-wallet');
  });
});

describe('wallet rejection detection', () => {
  it('recognises raw EIP-1193 rejections and the app\'s normalised funding error', async () => {
    const { isUserRejection } = await import('./flows');
    const { normalizeFundingError } = await import('@/lib/polymarket/funding');
    expect(isUserRejection(rejection())).toBe(true);
    expect(isUserRejection(normalizeFundingError(new Error('User rejected the request.')))).toBe(true);
    expect(isUserRejection(new Error('execution reverted'))).toBe(false);
  });
});

describe('refresh recovery', () => {
  it('an operation reloaded mid-signature is flagged for a check and cannot start another action', () => {
    const op = { id: 'x', kind: 'withdraw', action: { name: 'bridge-transfer', startedAt: 1 }, needsCheck: false } as unknown as FundingOp;
    const [loaded] = deserialize(JSON.stringify([op]));
    expect(loaded.action).toBeNull();
    expect(loaded.needsCheck).toBe(true);
  });

  it('reconciles a Perps deposit that went through before the refresh', async () => {
    const op = await startQrDeposit(h.deps, { polymarketWallet: WALLET, asset: USDC_BASE, family: 'evm' });
    h.ops.set(op.id, { ...h.ops.get(op.id)!, stage: 'in-wallet', perpsAmount: '24', needsCheck: true, error: { stage: 'perps-deposit', message: '', where: '' } } as DepositOp);
    h.state.recentDeposit = '0xfound';
    const { found, op: after } = await reconcile(h.deps, op.id);
    expect(found).toBe(true);
    expect((after as DepositOp).stage).toBe('perps-pending');
    expect((after as DepositOp).perpsTxHash).toBe('0xfound');
  });

  it('does not trust a restored credited stage until Perps confirms its transaction hash', async () => {
    const op = await startQrDeposit(h.deps, { polymarketWallet: WALLET, asset: USDC_BASE, family: 'evm' });
    h.ops.set(op.id, { ...h.ops.get(op.id)!, stage: 'credited', perpsTxHash: '0xdeposit', needsCheck: true,
      error: { stage: 'perps-deposit', message: 'Restored snapshot', where: 'Provider confirmation required.' } } as DepositOp);
    h.deps.perps.depositStatus = async () => 'unknown';
    expect((await reconcile(h.deps, op.id)).found).toBe(false);
    expect(h.ops.get(op.id)?.needsCheck).toBe(true);
    h.deps.perps.depositStatus = async () => 'confirmed';
    expect((await reconcile(h.deps, op.id)).found).toBe(true);
    expect(h.ops.get(op.id)?.needsCheck).toBe(false);
  });

  it('an absent withdrawal record remains uncertain and cannot be retried', async () => {
    h.state.withdrawResult = 'confirmed';
    const r = await reviewWithdraw(h.deps, { polymarketWallet: WALLET, destination: USDC_SOL, family: 'svm', recipient: SOL_RECIPIENT, amount: '25', withdrawable: 100 });
    h.state.withdrawResult = 'reject';
    await expect(executeWithdraw(h.deps, r)).rejects.toBeInstanceOf(FlowError);
    const id = [...h.ops.keys()][0];
    h.ops.set(id, { ...h.ops.get(id)!, stage: 'perps-withdrawing', needsCheck: true, error: { stage: 'perps-withdraw', message: '', where: '' } } as WithdrawOp);
    const { found, op } = await reconcile(h.deps, id);
    expect(found).toBe(false);
    expect((op as WithdrawOp).stage).toBe('perps-withdrawing');
    expect(op.needsCheck).toBe(true);
    expect(await h.deps.ops.begin(id, 'perps-withdraw')).toBe(false);
  });
});

// Keep the fixture typed: every withdrawal destination used above is a real listed asset.
const _check: BridgeAsset[] = [USDC_BASE, USDC_SOL, USDT_TRON];
void _check;


describe('funding recovery regressions', () => {
  it('keeps an empty bridge result locked; a later matching result resumes tracking', async () => {
    await expect(sendConnectedDeposit(h.deps, { reviewedQuote: validQuote(h.state.quote, h.state.t), polymarketWallet: WALLET, asset: USDC_BASE, amountBase: pusd(25), send: async () => { throw new Error('timeout'); } })).rejects.toThrow();
    const id = [...h.ops.keys()][0];
    expect((await reconcile(h.deps, id)).found).toBe(false);
    expect(h.ops.get(id)?.needsCheck).toBe(true);
    expect(await h.deps.ops.begin(id, 'source-transfer')).toBe(false);
    h.state.status = [tx({ createdTimeMs: h.state.t })];
    expect((await reconcile(h.deps, id)).found).toBe(true);
    expect(h.ops.get(id)?.needsCheck).toBe(false);
  });

  it('checks older bridge pages during explicit recovery', async () => {
    await expect(sendConnectedDeposit(h.deps, { reviewedQuote: validQuote(h.state.quote, h.state.t), polymarketWallet: WALLET, asset: USDC_BASE, amountBase: pusd(25), send: async () => { throw new Error('timeout'); } })).rejects.toThrow();
    const id = [...h.ops.keys()][0];
    const requested: Array<string | null | undefined> = [];
    h.deps.bridge.getStatus = async (_address, opts) => {
      requested.push(opts?.cursor);
      return opts?.cursor ? { transactions: [tx({ createdTimeMs: h.state.t, status: 'PROCESSING' })], nextCursor: null }
        : { transactions: [], nextCursor: 'page-2' };
    };
    const result = await reconcile(h.deps, id);
    expect(requested).toEqual([null, 'page-2']);
    expect(result.found).toBe(true);
    expect((result.op as DepositOp).stage).toBe('bridging');
  });

  it('caps a Perps deposit to both the verified receipt amount and current wallet balance', async () => {
    const op = await startQrDeposit(h.deps, { polymarketWallet: WALLET, asset: USDC_BASE, family: 'evm' });
    h.deps.ops.update(op.id, { stage: 'in-wallet', walletReceivedPusdBase: pusd(25).toString() });
    h.state.walletPusd = pusd(12);
    await expect(moveDepositToPerps(h.deps, op.id, 13)).rejects.toThrow(/no longer has this much/i);
    expect(h.calls.some((c) => c.startsWith('perps-deposit'))).toBe(false);
  });

  it('does not start another external handoff while this wallet has an unresolved Perps deposit', async () => {
    const op = await startQrDeposit(h.deps, { polymarketWallet: WALLET, asset: USDC_BASE, family: 'evm' });
    h.state.walletPusd = pusd(50);
    h.deps.ops.update(op.id, { stage: 'in-wallet', walletReceivedPusdBase: pusd(25).toString() });
    await h.deps.ops.add({ ...op, id: 'existing-pending', stage: 'perps-pending', perpsAmount: '25', perpsTxHash: '0xexisting' });

    await expect(moveDepositToPerps(h.deps, op.id, 25)).rejects.toMatchObject({ code: 'needs-check' });
    expect(h.calls.some((c) => c.startsWith('perps-deposit'))).toBe(false);
  });

  it('leaves verified pUSD in the receiving wallet if the active Perps account changed', async () => {
    const op = await startQrDeposit(h.deps, { polymarketWallet: WALLET, asset: USDC_BASE, family: 'evm' });
    h.state.walletPusd = pusd(25);
    h.deps.ops.update(op.id, { stage: 'in-wallet', walletReceivedPusdBase: pusd(25).toString() });
    h.deps.perps.deposit = async () => { throw new FundingWalletMismatchError(); };

    await expect(moveDepositToPerps(h.deps, op.id, 25)).rejects.toMatchObject({ code: 'account-mismatch' });
    const saved = h.ops.get(op.id) as DepositOp;
    expect(saved.stage).toBe('in-wallet');
    expect(saved.needsCheck).toBe(false);
    expect(saved.action).toBeNull();
    expect(saved.error?.where).toMatch(/remains in the Polymarket wallet/i);
  });

  it('persists deposit amount before submission and preserves its interrupted step', async () => {
    const op = await startQrDeposit(h.deps, { polymarketWallet: WALLET, asset: USDC_BASE, family: 'evm' });
    h.state.walletPusd = pusd(25);
    h.deps.ops.update(op.id, { stage: 'in-wallet', walletReceivedPusdBase: pusd(25).toString() });
    h.deps.perps.deposit = async (polymarketWallet, amount) => {
      expect(polymarketWallet).toBe(WALLET);
      expect(amount).toBe(25);
      const saved = h.ops.get(op.id)!;
      expect((saved as DepositOp).perpsAmount).toBe('25');
      const [loaded] = deserialize(JSON.stringify([saved]));
      expect(loaded.error?.stage).toBe('perps-deposit');
      throw new Error('timeout');
    };
    await expect(moveDepositToPerps(h.deps, op.id, 25)).rejects.toThrow('timeout');
    expect((await reconcile(h.deps, op.id)).op.needsCheck).toBe(true);
  });

  it('checks Perps credit by the existing hash without another deposit', async () => {
    const op = await startQrDeposit(h.deps, { polymarketWallet: WALLET, asset: USDC_BASE, family: 'evm' });
    h.state.walletPusd = pusd(25);
    h.deps.ops.update(op.id, { stage: 'in-wallet', walletReceivedPusdBase: pusd(25).toString() });
    h.state.depositResult = 'pending';
    await moveDepositToPerps(h.deps, op.id, 25);
    h.deps.perps.depositStatus = async (hash) => { expect(hash).toBe('0xdeposit'); return 'unknown'; };
    expect((await refreshPerpsDeposit(h.deps, op.id))?.stage).toBe('perps-pending');
    h.deps.perps.depositStatus = async () => 'confirmed';
    expect((await refreshPerpsDeposit(h.deps, op.id))?.stage).toBe('credited');
    await refreshPerpsDeposit(h.deps, op.id);
    expect(h.calls.filter((c) => c.startsWith('perps-deposit'))).toHaveLength(1);
  });

  it('rejects wrong-token and wrong-destination receipts', async () => {
    const op = await startQrDeposit(h.deps, { polymarketWallet: WALLET, asset: USDC_BASE, family: 'evm' });
    h.state.status = [tx({ fromTokenAddress: PUSD_ADDRESS }), tx({ toChainId: '1' })];
    expect((await pollBridge(h.deps, op.id))?.stage).toBe('awaiting-funds');
  });

  it('does not guess between two matching transfers', async () => {
    const op = await startQrDeposit(h.deps, { polymarketWallet: WALLET, asset: USDC_BASE, family: 'evm' });
    h.state.status = [tx({ createdTimeMs: h.state.t }), tx({ createdTimeMs: h.state.t + 1 })];
    expect((await pollBridge(h.deps, op.id))?.stage).toBe('awaiting-funds');
  });

  it('blocks unsupported withdrawal wallets before moving money', async () => {
    h.deps.wallet.withdrawalPreflight = async () => ({ mode: 'unsupported', walletType: 'safe', reason: 'Relayer unavailable' });
    await expect(reviewWithdraw(h.deps, { polymarketWallet: WALLET, destination: USDC_SOL, family: 'svm', recipient: SOL_RECIPIENT, amount: '25', withdrawable: 100 })).rejects.toMatchObject({ code: 'unsupported' });
    expect(h.calls.some((c) => c.startsWith('perps-withdraw'))).toBe(false);
  });
});
