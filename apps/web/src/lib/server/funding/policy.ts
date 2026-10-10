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
import { toFunctionSelector } from 'viem';

/** Deposit Wallet factory (docs: perps/fund-your-account, relayer submit `to`). */
export const DEPOSIT_WALLET_FACTORY = '0x00000000000fb5c9adea0298d729a0cb3823cc07';
/** pUSD collateral token and Perps deposit contract (docs: perps/fund-your-account). */
export const PUSD = '0xc011a7e12a19f7b1f670d46f03b03f3342e82dfb';
export const PERPS_DEPOSIT = '0xdca4af75705dbb50f62437045aff9921947917d2';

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

/** A call inside a WALLET batch: approvals anywhere; pUSD transfers and Perps deposits only. */
function callAllowed(call: { target?: unknown; data?: unknown; value?: unknown }): boolean {
  const target = lower(call.target);
  const data = lower(call.data);
  if (call.value != null && String(call.value) !== '0') return false; // no native value moves
  const sel = data.slice(0, 10);
  if (sel === SEL.approve || sel === SEL.setApprovalForAll) return /^0x[0-9a-f]{40}$/.test(target);
  if (sel === SEL.transfer) return target === PUSD;
  if (sel === SEL.deposit) return target === PERPS_DEPOSIT;
  return false;
}

export function checkRelayerRequest(req: { method?: unknown; path?: unknown; body?: unknown }, signer: string): PolicyResult {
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
      const params = body.depositWalletParams as { calls?: unknown } | undefined;
      const calls = Array.isArray(params?.calls) ? (params!.calls as Record<string, unknown>[]) : null;
      if (!calls || calls.length === 0 || calls.length > 8) return { ok: false, reason: 'bad call list' };
      return calls.every(callAllowed) ? { ok: true } : { ok: false, reason: 'call not allowed' };
    }
    return { ok: false, reason: `type ${String(body.type)} not allowed` };
  }
  return { ok: false, reason: `${method} ${pathname} not allowed` };
}
