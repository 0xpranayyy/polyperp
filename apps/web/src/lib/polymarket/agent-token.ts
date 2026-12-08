/**
 * The agent credential token: how one account's delegated trading access
 * reaches an MCP server running on the user's own machine.
 *
 * Why a token at all. Polymarket's delegated Perps credential is
 * `{ proxy, privateKey, secret, expiresAt }` — a bearer key the SDK mints
 * itself. There is no "authorise this agent's public key" path for Perps:
 * `authorizeSessionKey` exists but its scopes are CLOB/COMBOSRFQ/ALL, and
 * `openPerpsSession` resumes from credentials, not from an address. So the key
 * material has to physically move from the browser that signed for it to the
 * machine the agent runs on. This module is the format it moves in.
 *
 * It deliberately moves by copy-and-paste. The alternative — a short code the
 * user types, redeemed against a PerpsX endpoint — would mean our servers
 * holding users' trading keys, even briefly. A token that goes straight from
 * the page to a terminal never touches our infrastructure, so there is nothing
 * to breach and nothing to log.
 *
 * What it contains, and why both halves are needed:
 *   - `perps`: the delegated session key. Signs orders. Cannot move funds off
 *     the account. Stops working by itself at `expiresAt` (7 days maximum).
 *   - `clob`: the SDK's CLOB API credentials. `openPerpsSession` requires a
 *     `BaseSecureClient`, and without these the SDK asks the signer for a
 *     typed-data signature — which an unattended server cannot produce. These
 *     do NOT expire, so revoking the Perps key stops Perps trading but leaves
 *     these valid. That is a real widening of what the token carries, and the
 *     page that issues one says so in those words.
 *
 * This module is imported by `apps/mcp` as well as the browser, so it stays
 * pure: no React, no zustand, no browser-only API, and the validation is
 * hand-written rather than zod, so the two apps' different zod majors cannot
 * make the same token parse differently on each side.
 *
 * Nothing here ever logs, throws or formats the secret fields. A rejection says
 * which field was wrong and never what it held.
 */

/**
 * Label on the delegated key, so an agent key is distinguishable from a browser
 * key in Polymarket's session list and can be revoked on its own.
 *
 * It must differ from `SESSION_LABEL`: `slotsToFree` only ever deletes keys
 * carrying the web label, so a live agent key is never sacrificed to make room
 * for a browser session.
 */
export const AGENT_SESSION_LABEL = 'polyperp-agent';

/** Versioned, so a future format change is a clear rejection and not a misparse. */
export const AGENT_TOKEN_PREFIX = 'pxa1_';

/** Polymarket's ceiling on a delegated key. Also this token's maximum usefulness. */
export const AGENT_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface AgentTokenPayload {
  account: { signer: string; wallet: string; walletType: number };
  clob: { key: string; secret: string; passphrase: string };
  perps: { proxy: string; privateKey: string; secret: string; expiresAt: number };
}

/** Thrown for any malformed token. Its message never contains token contents. */
export class AgentTokenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AgentTokenError';
  }
}

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const PRIVATE_KEY = /^0x[0-9a-fA-F]{64}$/;

function base64UrlEncode(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlDecode(encoded: string): string {
  const padded = encoded.replace(/-/g, '+').replace(/_/g, '/')
    + '='.repeat((4 - (encoded.length % 4)) % 4);
  const binary = atob(padded);
  return new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
}

/** One line the user can copy. Not a URL: this must never reach a query string. */
export function encodeAgentToken(payload: AgentTokenPayload): string {
  return AGENT_TOKEN_PREFIX + base64UrlEncode(JSON.stringify({ v: 1, ...payload }));
}

function str(source: Record<string, unknown>, field: string, pattern?: RegExp): string {
  const value = source[field];
  if (typeof value !== 'string' || value.length === 0) {
    throw new AgentTokenError(`This token is missing "${field}". Generate a new one in the web app.`);
  }
  if (pattern && !pattern.test(value)) {
    throw new AgentTokenError(`This token's "${field}" is not in the expected form. Generate a new one in the web app.`);
  }
  return value;
}

function section(source: Record<string, unknown>, field: string): Record<string, unknown> {
  const value = source[field];
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new AgentTokenError(`This token is missing its "${field}" section. Generate a new one in the web app.`);
  }
  return value as Record<string, unknown>;
}

/**
 * Parse and fully validate a pasted token.
 *
 * Validation is strict on purpose: this is the one place untrusted text becomes
 * credentials the server will sign orders with, so a near-miss must be a clear
 * rejection rather than a confusing failure later, mid-order.
 */
export function decodeAgentToken(token: string): AgentTokenPayload {
  const trimmed = token.trim();
  if (!trimmed) throw new AgentTokenError('No token was given.');
  if (!trimmed.startsWith(AGENT_TOKEN_PREFIX)) {
    throw new AgentTokenError(`A PerpsX agent token starts with "${AGENT_TOKEN_PREFIX}". Copy the whole line from the web app.`);
  }
  const body = trimmed.slice(AGENT_TOKEN_PREFIX.length);
  if (!/^[A-Za-z0-9_-]+$/.test(body)) {
    throw new AgentTokenError('This token contains characters that are not part of one. Copy the whole line again, with no line breaks.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(base64UrlDecode(body));
  } catch {
    throw new AgentTokenError('This token could not be read. Copy the whole line again, with no line breaks.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new AgentTokenError('This token does not contain an agent credential.');
  }

  const root = parsed as Record<string, unknown>;
  if (root.v !== 1) {
    throw new AgentTokenError('This token was made by a different version of PerpsX. Generate a new one in the web app.');
  }

  const account = section(root, 'account');
  const clob = section(root, 'clob');
  const perps = section(root, 'perps');

  const walletType = account.walletType;
  if (typeof walletType !== 'number' || !Number.isInteger(walletType) || walletType < 0 || walletType > 3) {
    throw new AgentTokenError('This token\'s account type is not one this server recognises. Generate a new one in the web app.');
  }
  const expiresAt = perps.expiresAt;
  if (typeof expiresAt !== 'number' || !Number.isInteger(expiresAt) || expiresAt <= 0) {
    throw new AgentTokenError('This token has no usable expiry. Generate a new one in the web app.');
  }

  return {
    account: {
      signer: str(account, 'signer', ADDRESS),
      wallet: str(account, 'wallet', ADDRESS),
      walletType,
    },
    clob: {
      key: str(clob, 'key'),
      secret: str(clob, 'secret'),
      passphrase: str(clob, 'passphrase'),
    },
    perps: {
      proxy: str(perps, 'proxy', ADDRESS),
      privateKey: str(perps, 'privateKey', PRIVATE_KEY),
      secret: str(perps, 'secret'),
      expiresAt,
    },
  };
}
