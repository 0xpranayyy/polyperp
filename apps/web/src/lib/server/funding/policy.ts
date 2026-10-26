/**
 * Which Polymarket relayer requests PerpsX will builder-sign for a signed-in
 * user. The Builder secret stays on the server; this decides what it vouches
 * for. Anything not listed here is refused.
 *
 * Relayer calls the SDK makes for Deposit Wallet funding (from @polymarket/client):
 *   GET  /deployed                               — is the wallet deployed
 *   GET  /v1/account/transactions/params         — WALLET nonce for the signer
 *   GET  /v1/account/transactions/{id}           — transaction status
 *   POST /submit                                 — WALLET-CREATE or a signed WALLET batch
 */
import { decodeFunctionData, erc20Abi, parseAbi, toFunctionSelector } from 'viem';
import { PERPS_DEPOSIT_ADDRESS } from '@/lib/polymarket/funding';

/** Deposit Wallet factory (docs: perps/fund-your-account, relayer submit `to`). */
export const DEPOSIT_WALLET_FACTORY = '0x00000000000fb5c9adea0298d729a0cb3823cc07';
/** pUSD collateral token and Perps deposit contract (docs: perps/fund-your-account). */
export const PUSD = '0xc011a7e12a19f7b1f670d46f03b03f3342e82dfb';
export const PERPS_DEPOSIT = PERPS_DEPOSIT_ADDRESS;
/** ERC-1155 position tokens: Conditional Tokens and the Position Manager. */
export const CONDITIONAL_TOKENS = '0x4d97dcd97ec945f40cf65f87097ace5ea0476045';
export const POSITION_MANAGER = '0x006f54f7f9a22e0000cc2ab60031000000ae9fef';

/**
 * Polymarket production contracts that `setupTradingApprovals()` and
 * `depositToPerps()` approve as spenders or operators (SDK 0.12.0). Copied
 * rather than read from the SDK at runtime because its contract table is not
 * part of the public types; policy.test.ts checks this list against the SDK so
 * an upgrade that adds a contract fails a test instead of breaking deposits.
 */
export const APPROVAL_SPENDERS: Record<string, string> = {
  standardExchange: '0xe111180000d2663c0091e4f400237545b87b996b',
  negRiskExchange: '0xe2222d279d744050d28e00520010520000310f59',
  exchangeV3: '0xe3333700ca9d93003f00f0f71f8515005f6c00aa',
  collateralAdapter: '0xada100db00ca00073811820692005400218fce1f',
  negRiskCollateralAdapter: '0xada2005600dec949baf300f4c6120000bdb6eaab',
  protocolV2Router: '0x12121212006e4cd160d18e3f00711da5c3372600',
  binaryModule: '0x1000008dd9001b968442c1000017eae6e0da00ba',
  negRiskModule: '0x200000900045e3b6259600682756002200028933',
  autoRedeemOperator: '0xa1200000d0002264c9a1698e001292d00e1b00af',
  perpsDepositContract: PERPS_DEPOSIT,
};

const SEL = {
  approve: toFunctionSelector('approve(address,uint256)'),
  setApprovalForAll: toFunctionSelector('setApprovalForAll(address,bool)'),
  transfer: toFunctionSelector('transfer(address,uint256)'),
  deposit: toFunctionSelector('deposit(address,uint256,address)'),
};

export type PolicyResult = { ok: true } | { ok: false; reason: string };

const lower = (v: unknown) => (typeof v === 'string' ? v.toLowerCase() : '');

function splitPath(path: string): { pathname: string; params: URLSearchParams } {
  const [pathname, query = ''] = path.split('?');
  return { pathname, params: new URLSearchParams(query) };
}

/**
 * Approvals are limited to what the funding flows actually grant: pUSD
 * allowances and position-token operator approvals, each to one of the
 * Polymarket contracts above. Previously any token could be approved to any
 * spender, which let a signed-in wallet spend PerpsX-sponsored gas on
 * arbitrary approvals.
 */
const SPENDERS = new Set(Object.values(APPROVAL_SPENDERS));
const APPROVABLE_ERC20 = new Set([PUSD]);
const APPROVABLE_ERC1155 = new Set([CONDITIONAL_TOKENS, POSITION_MANAGER]);
/** Every call is allow-listed, so this only bounds the batch: room for the full approval set plus a deposit. */
const MAX_CALLS = 32;
const erc1155ApprovalAbi = parseAbi(['function setApprovalForAll(address operator, bool approved)']);

/** Recovery accounts may make read-only relayer lookups and one pre-authorized pUSD bridge transfer. */
export function isRecoveryRelayerRequest(req: { method?: unknown; path?: unknown; body?: unknown }): boolean {
  const method = String(req.method ?? '').toUpperCase();
  if (method === 'GET') return true; // checkRelayerRequest has already allow-listed the GET path/address.
  if (method !== 'POST' || req.path !== '/submit') return false;
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body as Record<string, unknown>;
    const params = body?.depositWalletParams as { calls?: unknown } | undefined;
    const calls = Array.isArray(params?.calls) ? params.calls as Record<string, unknown>[] : [];
    return body?.type === 'WALLET' && calls.length === 1
      && lower(calls[0]?.target) === PUSD
      && lower(calls[0]?.data).slice(0, 10) === SEL.transfer;
  } catch { return false; }
}

function approvalAllowed(target: string, data: string, sel: string): boolean {
  try {
    if (sel === SEL.approve) {
      if (!APPROVABLE_ERC20.has(target)) return false;
      const { args } = decodeFunctionData({ abi: erc20Abi, data: data as `0x${string}` });
      return SPENDERS.has(String(args[0]).toLowerCase());
    }
    if (!APPROVABLE_ERC1155.has(target)) return false;
    const { args } = decodeFunctionData({ abi: erc1155ApprovalAbi, data: data as `0x${string}` });
    return SPENDERS.has(String(args[0]).toLowerCase());
  } catch {
    return false; // undecodable calldata
  }
}

/** A call inside a WALLET batch: approvals to Polymarket contracts; pUSD transfers and Perps deposits only. */
function callAllowed(call: { target?: unknown; data?: unknown; value?: unknown }): boolean {
  const target = lower(call.target);
  const data = lower(call.data);
  if (call.value != null && String(call.value) !== '0') return false; // no native value moves
  const sel = data.slice(0, 10);
  if (sel === SEL.approve || sel === SEL.setApprovalForAll) return approvalAllowed(target, data, sel);
  if (sel === SEL.transfer) return target === PUSD;
  if (sel === SEL.deposit) return target === PERPS_DEPOSIT;
  return false;
}

export function checkRelayerRequest(req: { method?: unknown; path?: unknown; body?: unknown }, signer: string, withdrawalGrant?: { wallet: string; to: string; amount: string } | null): PolicyResult {
  const method = String(req.method ?? '').toUpperCase();
  const path = typeof req.path === 'string' ? req.path : '';
  const me = signer.toLowerCase();
  if (!path.startsWith('/')) return { ok: false, reason: 'bad path' };
  const { pathname, params } = splitPath(path);

  if (method === 'GET') {
    if (pathname === '/deployed') return { ok: true };
    if (pathname === '/v1/account/transactions/params') {
      return lower(params.get('address')) === me ? { ok: true } : { ok: false, reason: 'nonce for another address' };
    }
    if (/^\/v1\/account\/transactions\/[A-Za-z0-9_-]{1,100}$/.test(pathname)) return { ok: true };
    return { ok: false, reason: `GET ${pathname} not allowed` };
  }

  if (method === 'POST' && pathname === '/submit') {
    let body: Record<string, unknown>;
    try {
      body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body as Record<string, unknown>);
    } catch {
      return { ok: false, reason: 'body is not JSON' };
    }
    if (!body || typeof body !== 'object') return { ok: false, reason: 'missing body' };
    if (lower(body.from) !== me) return { ok: false, reason: 'from is not the signed-in wallet' };
    if (lower(body.to) !== DEPOSIT_WALLET_FACTORY) return { ok: false, reason: 'unexpected relayer target' };
    if (body.type === 'WALLET-CREATE') return { ok: true };
    if (body.type === 'WALLET') {
      const params = body.depositWalletParams as { calls?: unknown; depositWallet?: unknown } | undefined;
      const calls = Array.isArray(params?.calls) ? (params!.calls as Record<string, unknown>[]) : null;
      // setupTradingApprovals() sends every missing approval in one batch: 17
      // for a new Deposit Wallet with SDK 0.12. The old cap of 8 refused that
      // batch, so a wallet PerpsX created could never make its first deposit.
      if (!calls || calls.length === 0 || calls.length > MAX_CALLS) return { ok: false, reason: 'bad call list' };
      const transfers = calls.filter((call) => lower(call.target) === PUSD && lower(call.data).slice(0, 10) === SEL.transfer);
      if (transfers.length) {
        if (transfers.length !== 1 || calls.length !== 1 || !withdrawalGrant) return { ok: false, reason: 'pUSD transfer requires an exact withdrawal grant' };
        if (lower(params?.depositWallet) !== withdrawalGrant.wallet.toLowerCase()) return { ok: false, reason: 'transfer wallet does not match withdrawal grant' };
        try {
          const { args } = decodeFunctionData({ abi: erc20Abi, data: String(transfers[0].data) as `0x${string}` });
          if (lower(args[0]) !== withdrawalGrant.to.toLowerCase() || String(args[1]) !== withdrawalGrant.amount) return { ok: false, reason: 'transfer does not match withdrawal grant' };
        } catch { return { ok: false, reason: 'invalid pUSD transfer' }; }
      }
      return calls.every(callAllowed) ? { ok: true } : { ok: false, reason: 'call not allowed' };
    }
    return { ok: false, reason: `type ${String(body.type)} not allowed` };
  }
  return { ok: false, reason: `${method} ${pathname} not allowed` };
}
