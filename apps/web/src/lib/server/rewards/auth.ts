import 'server-only';
import { SignJWT, jwtVerify } from 'jose';
import { createPublicClient, http, type Hex } from 'viem';
import { generateSiweNonce, parseSiweMessage } from 'viem/siwe';
import { RewardsError } from './service';

export const NONCE_COOKIE = 'px_rw_nonce';
export const SESSION_COOKIE = 'px_rw_session';
const NONCE_TTL_S = 10 * 60;
export const SESSION_TTL_S = 30 * 24 * 60 * 60;
/** Polygon mainnet. Not imported from `viem/chains`, which drags every chain definition into the server bundle. */
const POLYGON_CHAIN_ID = 137;
// polygon-rpc.com now rejects requests ("API key disabled"); viem's default Polygon RPC works.
const POLYGON_RPC = 'https://polygon.drpc.org';

/** Rewards needs all three; any missing value disables every rewards route. */
export function rewardsServerEnabled(): boolean {
  return process.env.REWARDS_ENABLED === 'true'
    && !!process.env.DATABASE_URL?.trim()
    && (process.env.REWARDS_JWT_SECRET?.trim().length ?? 0) >= 32;
}

function key(): Uint8Array {
  return new TextEncoder().encode(process.env.REWARDS_JWT_SECRET!.trim());
}

export const cookieOptions = (maxAge: number) => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax' as const,
  path: '/',
  maxAge,
});

export async function issueNonce(): Promise<{ nonce: string; token: string }> {
  const nonce = generateSiweNonce();
  const token = await new SignJWT({ nonce, typ: 'nonce' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${NONCE_TTL_S}s`)
    .sign(key());
  return { nonce, token };
}

let rpc: ReturnType<typeof createPublicClient> | null = null;
function rpcClient() {
  if (!rpc) {
    rpc = createPublicClient({ transport: http(process.env.NEXT_PUBLIC_RPC_URL || POLYGON_RPC) });
  }
  return rpc;
}

/**
 * Verify a Sign-In With Ethereum message against the nonce we issued.
 * Smart-contract wallets are supported through ERC-1271/6492 via viem.
 */
export async function verifySignIn(input: {
  message: string;
  signature: string;
  host: string;
  nonceToken: string | undefined;
  now: number;
}): Promise<{ address: string; nonce: string }> {
  if (!input.nonceToken) throw new RewardsError('nonce_missing', 401);
  let nonce: string;
  try {
    const { payload } = await jwtVerify(input.nonceToken, key());
    if (payload.typ !== 'nonce' || typeof payload.nonce !== 'string') throw new Error('bad nonce');
    nonce = payload.nonce;
  } catch {
    throw new RewardsError('nonce_invalid', 401);
  }

  const parsed = parseSiweMessage(input.message);
  if (!parsed.address || parsed.nonce !== nonce) throw new RewardsError('nonce_mismatch', 401);
  if (parsed.domain !== input.host) throw new RewardsError('domain_mismatch', 401);
  if (parsed.chainId !== POLYGON_CHAIN_ID) throw new RewardsError('wrong_chain', 401);
  const issued = parsed.issuedAt?.getTime() ?? 0;
  if (Math.abs(input.now - issued) > NONCE_TTL_S * 1000) throw new RewardsError('message_expired', 401);
  if (!/^0x[0-9a-fA-F]+$/.test(input.signature)) throw new RewardsError('signature_invalid', 401);

  const ok = await rpcClient().verifySiweMessage({
    message: input.message,
    signature: input.signature as Hex,
    domain: input.host,
    nonce,
    time: new Date(input.now),
  });
  if (!ok) throw new RewardsError('signature_invalid', 401);
  return { address: parsed.address.toLowerCase(), nonce };
}

export async function issueSession(address: string): Promise<string> {
  return new SignJWT({ typ: 'session' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(address)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_TTL_S}s`)
    .sign(key());
}

export async function readSession(token: string | undefined): Promise<string | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key());
    if (payload.typ !== 'session' || typeof payload.sub !== 'string') return null;
    return /^0x[0-9a-f]{40}$/.test(payload.sub) ? payload.sub : null;
  } catch {
    return null;
  }
}
