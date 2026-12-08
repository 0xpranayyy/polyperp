/**
 * The credential file.
 *
 * What is stored, and why it is this and not the owner's wallet key:
 *
 * A Polymarket Perps trading session is a *delegated* key — `PerpsCredentials`
 * = { proxy, privateKey, secret, expiresAt } — authorised for at most 7 days by
 * one EIP-712 signature from the account's wallet. Orders are signed by that
 * delegated key, not by the wallet, so a server that holds only the delegated
 * key can trade and nothing else: it cannot move funds off the account, and it
 * stops working on its own at `expiresAt`.
 *
 * Alongside it we store the SDK's separate CLOB `ApiKeyCreds`. With those
 * present, `createSecureClient` authenticates without asking the signer for a
 * typed-data signature (see `beginAuthentication` in @polymarket/client), which
 * is what lets this server start unattended with no wallet key anywhere.
 *
 * The owner's root private key is therefore never written here. It is supplied
 * once, in the environment of the one-off `npm run authorize` command, and
 * dropped when that command exits.
 */
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import type { ApiKeyCreds } from '@polymarket/bindings/clob';
import type { PerpsCredentials } from '@polymarket/client';
import { CREDENTIALS_FILE, homeFile } from './paths.js';
import { SECRET_FILE_MODE, fileMode, writeJsonFile } from './fs-util.js';
import { SessionExpiredError, ToolError } from './errors.js';
import { registerSecret } from './redact.js';

const AddressSchema = z.string().regex(/^0x[0-9a-fA-F]{40}$/, 'expected a 0x address');

export const StoredCredentialsSchema = z
  .object({
    version: z.literal(1),
    account: z.object({
      /** The EOA that authorised the session. */
      signer: AddressSchema,
      /** The Polymarket account the session trades as (Deposit Wallet, Safe, Proxy or the EOA itself). */
      wallet: AddressSchema,
      /** 0 EOA, 1 proxy, 2 safe, 3 deposit wallet. */
      walletType: z.number().int().min(0).max(3),
    }),
    /** SDK CLOB auth; avoids a wallet signature when the client starts. */
    clob: z.object({
      key: z.string().min(1),
      secret: z.string().min(1),
      passphrase: z.string().min(1),
    }),
    /** The delegated Perps session key. */
    perps: z.object({
      proxy: AddressSchema,
      privateKey: z.string().min(1),
      secret: z.string().min(1),
      expiresAt: z.number().int().positive(),
    }),
    label: z.string().min(1),
    createdAt: z.number().int().positive(),
  })
  .strict();

export type StoredCredentials = z.infer<typeof StoredCredentialsSchema>;

/** Safe to return to a model: no key material, no secret. */
export type CredentialSummary = {
  signer: string;
  wallet: string;
  walletType: number;
  label: string;
  sessionExpiresAt: string;
  msUntilExpiry: number;
  expired: boolean;
  /** True inside the last hour, so an agent can finish up rather than be cut off. */
  expiringSoon: boolean;
};

/** Mirrors the web app's renew window. */
export const EXPIRY_WARNING_MS = 60 * 60 * 1000;
/** Treat a session as gone this long before its stated expiry (clock skew). */
export const EXPIRY_SKEW_MS = 60 * 1000;

export function credentialsPath(): string {
  return homeFile(CREDENTIALS_FILE);
}

export function parseCredentials(raw: unknown): StoredCredentials {
  const parsed = StoredCredentialsSchema.safeParse(raw);
  if (!parsed.success) {
    // Never echo the document: it holds key material.
    const where = parsed.error.issues.map((issue) => issue.path.join('.') || '(root)').join(', ');
    throw new ToolError('not_authorized', `Credential file at ${credentialsPath()} is not in the expected shape (problem at: ${where}). Re-run \`npm run authorize -w @polyperp/mcp\`.`);
  }
  return parsed.data;
}

/**
 * Read and validate. Refuses a file that other users on the machine can read:
 * a credential this loose should be replaced, not used.
 */
export function loadCredentials(): StoredCredentials {
  const path = credentialsPath();
  const mode = fileMode(path);
  if (mode === null) {
    throw new ToolError(
      'not_authorized',
      `No Perps credentials at ${path}. Run \`npm run authorize -w @polyperp/mcp\` once on this machine to mint a trading session key.`,
    );
  }
  if ((mode & 0o077) !== 0) {
    throw new ToolError(
      'not_authorized',
      `Credential file ${path} is mode ${mode.toString(8)}; it must be ${SECRET_FILE_MODE.toString(8)} (owner-only). `
        + `Run \`chmod 600 ${path}\`, or re-authorise, before trading.`,
    );
  }
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new ToolError('not_authorized', `Credential file at ${path} could not be read: ${(error as Error).name}. Re-run \`npm run authorize -w @polyperp/mcp\`.`);
  }
  const credentials = parseCredentials(raw);
  // Anything that could otherwise surface in an SDK error or a log line.
  registerSecret(credentials.perps.privateKey);
  registerSecret(credentials.perps.secret);
  registerSecret(credentials.clob.secret);
  registerSecret(credentials.clob.passphrase);
  registerSecret(credentials.clob.key);
  return credentials;
}

export function saveCredentials(credentials: StoredCredentials): void {
  parseCredentials(credentials);
  writeJsonFile(credentialsPath(), credentials);
}

export function summarize(credentials: StoredCredentials, now = Date.now()): CredentialSummary {
  const expiresAt = credentials.perps.expiresAt;
  const msUntilExpiry = expiresAt - now;
  return {
    signer: credentials.account.signer,
    wallet: credentials.account.wallet,
    walletType: credentials.account.walletType,
    label: credentials.label,
    sessionExpiresAt: new Date(expiresAt).toISOString(),
    msUntilExpiry,
    expired: msUntilExpiry <= EXPIRY_SKEW_MS,
    expiringSoon: msUntilExpiry > EXPIRY_SKEW_MS && msUntilExpiry <= EXPIRY_WARNING_MS,
  };
}

/**
 * Expiry is explicit and terminal. A tool call against an expired session says
 * so and stops; it never starts a signing flow, because nobody is at the
 * keyboard to approve one and a silent new session key would be a 7-day
 * trading grant the owner never agreed to.
 */
export function assertSessionLive(credentials: StoredCredentials, now = Date.now()): void {
  if (credentials.perps.expiresAt - now <= EXPIRY_SKEW_MS) {
    throw new SessionExpiredError(credentials.perps.expiresAt);
  }
}

/**
 * The SDK brands these fields (`ApiKey`, `EvmAddress`, `PrivateKey`) so a raw
 * string cannot be passed by accident. A credential read off disk is a raw
 * string by definition, so the branding is asserted here, once, after the zod
 * schema above has already checked the shapes the brands stand for.
 */
export function clobCredsOf(credentials: StoredCredentials): ApiKeyCreds {
  return credentials.clob as unknown as ApiKeyCreds;
}

export function perpsCredsOf(credentials: StoredCredentials): PerpsCredentials {
  return credentials.perps as unknown as PerpsCredentials;
}
