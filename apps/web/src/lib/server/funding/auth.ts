import 'server-only';
import { SignJWT, jwtVerify } from 'jose';
import { createPublicClient, http, type Hex } from 'viem';
import { generateSiweNonce, parseSiweMessage } from 'viem/siwe';
import { isBuilderConfigured } from '@/lib/server/builder';

/**
 * A short sign-in used only to authorize builder-signed relayer requests for
 * the user's own Polymarket Deposit Wallet (creation, approvals, deposits,
 * transfers). Stateless: the nonce and session are signed JWT cookies.
 */
export const FUND_NONCE_COOKIE = 'px_fund_nonce';
export const FUND_SESSION_COOKIE = 'px_fund_session';
const NONCE_TTL_S = 10 * 60;
export const FUND_SESSION_TTL_S = 12 * 60 * 60;
const POLYGON_CHAIN_ID = 137;
const POLYGON_RPC = process.env.NEXT_PUBLIC_POLYGON_RPC_URL || process.env.NEXT_PUBLIC_RPC_URL || 'https://polygon.drpc.org';

function secret(): string | null {
  const s = (process.env.FUNDING_SESSION_SECRET || process.env.REWARDS_JWT_SECRET || '').trim();
  return s.length >= 32 ? s : null;
}

/** Wallet setup needs the Builder credentials (gasless relayer) and a session secret. */
export function walletSetupEnabled(): boolean {
  return isBuilderConfigured() && secret() !== null;
}

const key = () => new TextEncoder().encode(secret()!);

export const fundCookieOptions = (maxAge: number) => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'strict' as const,
  path: '/',
  maxAge,
});

export class FundingAuthError extends Error {
  constructor(readonly code: string, readonly status = 401) { super(code); }
}

export async function issueFundNonce(): Promise<{ nonce: string; token: string }> {
  const nonce = generateSiweNonce();
  const token = await new SignJWT({ nonce, typ: 'fund-nonce' })
    .setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime(`${NONCE_TTL_S}s`).sign(key());
  return { nonce, token };
}

let rpc: ReturnType<typeof createPublicClient> | null = null;
const rpcClient = () => (rpc ??= createPublicClient({ transport: http(POLYGON_RPC) }));

/** Verify SIWE (EOA, ERC-1271 and ERC-6492 signatures via viem) against our nonce. */
export async function verifyFundSignIn(input: { message: string; signature: string; host: string; nonceToken: string | undefined; now: number }): Promise<string> {
  if (!input.nonceToken) throw new FundingAuthError('nonce_missing');
  let nonce: string;
  try {
    const { payload } = await jwtVerify(input.nonceToken, key());
    if (payload.typ !== 'fund-nonce' || typeof payload.nonce !== 'string') throw new Error('bad');
    nonce = payload.nonce;
  } catch {
    throw new FundingAuthError('nonce_invalid');
  }
  const parsed = parseSiweMessage(input.message);
  if (!parsed.address || parsed.nonce !== nonce) throw new FundingAuthError('nonce_mismatch');
  if (parsed.domain !== input.host) throw new FundingAuthError('domain_mismatch');
  if (parsed.chainId !== POLYGON_CHAIN_ID) throw new FundingAuthError('wrong_chain');
  const issued = parsed.issuedAt?.getTime() ?? 0;
  if (Math.abs(input.now - issued) > NONCE_TTL_S * 1000) throw new FundingAuthError('message_expired');
  if (!/^0x[0-9a-fA-F]+$/.test(input.signature)) throw new FundingAuthError('signature_invalid');
  const ok = await rpcClient().verifySiweMessage({
    message: input.message, signature: input.signature as Hex, domain: input.host, nonce, time: new Date(input.now),
  });
  if (!ok) throw new FundingAuthError('signature_invalid');
  return parsed.address.toLowerCase();
}

export async function issueFundSession(address: string): Promise<string> {
  return new SignJWT({ typ: 'fund-session' })
    .setProtectedHeader({ alg: 'HS256' }).setSubject(address).setIssuedAt().setExpirationTime(`${FUND_SESSION_TTL_S}s`).sign(key());
}

export async function readFundSession(token: string | undefined): Promise<string | null> {
  if (!token || !secret()) return null;
  try {
    const { payload } = await jwtVerify(token, key());
    if (payload.typ !== 'fund-session' || typeof payload.sub !== 'string') return null;
    return /^0x[0-9a-f]{40}$/.test(payload.sub) ? payload.sub : null;
  } catch {
    return null;
  }
}

// Simple per-signer limit. In-memory: per server instance, which is enough to
// stop a runaway client; the relayer applies its own limits too.
const hits = new Map<string, number[]>();
export function rateLimited(signer: string, max = 40, windowMs = 60_000): boolean {
  const now = Date.now();
  const list = (hits.get(signer) ?? []).filter((t) => now - t < windowMs);
  list.push(now);
  hits.set(signer, list);
  return list.length > max;
}
