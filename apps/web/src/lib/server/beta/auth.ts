import 'server-only';
import { createRemoteJWKSet, SignJWT, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { BetaError } from './service';

export const BETA_SESSION_COOKIE = 'px_beta_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 14;
let jwks: JWTVerifyGetKey | null = null;

function sessionKey(): Uint8Array {
  const secret = process.env.BETA_SESSION_KEY?.trim() || process.env.BETA_SESSION_SECRET?.trim() || '';
  if (secret.length < 32) throw new BetaError('beta_not_configured', 503);
  return new TextEncoder().encode(secret);
}

function appId(): string {
  const value = process.env.NEXT_PUBLIC_PRIVY_APP_ID?.trim();
  if (!value) throw new BetaError('beta_not_configured', 503);
  return value;
}

export async function verifyPrivyToken(token: string): Promise<string> {
  try {
    const id = appId();
    jwks ??= createRemoteJWKSet(new URL(`https://auth.privy.io/v1/apps/${encodeURIComponent(id)}/jwks.json`));
    const { payload } = await jwtVerify(token, jwks, {
      typ: 'JWT', algorithms: ['ES256'], issuer: 'privy.io', audience: id,
    });
    if (typeof payload.sub !== 'string' || !payload.sub.startsWith('did:privy:')) throw new Error('invalid subject');
    return payload.sub;
  } catch (error) {
    if (error instanceof BetaError) throw error;
    throw new BetaError('privy_auth_invalid', 401);
  }
}

export async function issueBetaSession(userId: string): Promise<string> {
  return new SignJWT({ typ: 'beta-session' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_TTL_SECONDS}s`)
    .sign(sessionKey());
}

export async function readBetaSession(token: string | undefined): Promise<string | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, sessionKey());
    if (payload.typ !== 'beta-session' || typeof payload.sub !== 'string') return null;
    return payload.sub;
  } catch {
    return null;
  }
}

export const betaCookieOptions = (maxAge: number) => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax' as const,
  path: '/',
  maxAge,
});

export function betaSessionTtlSeconds() { return SESSION_TTL_SECONDS; }
