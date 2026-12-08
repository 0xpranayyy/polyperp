/**
 * Sign in with a token from the PerpsX web app. Run by a human, in a terminal.
 *
 *   npm run login -w @polyperp/mcp -- pxa1_…
 *   npm run login -w @polyperp/mcp            (then paste when prompted)
 *
 * This is the path a user takes. `authorize.ts` is the other one, for an
 * operator who has the account's own private key to hand; this one never asks
 * for that key, because the web app has already done the signing.
 *
 * What happens here: the token is decoded and fully validated, the delegated
 * key inside it is proved against Polymarket with one authenticated read, and
 * only then is it written to `~/.perpsx-mcp/credentials.json` at mode 0600. A
 * token that cannot read the account is never saved, so a failed login leaves
 * any previous working credential untouched.
 *
 * The token is a bearer credential. It is registered with the redactor on the
 * way in, never printed, and never written anywhere except the 0600 credential
 * file. Reading it from stdin is offered because an argument is visible in the
 * shell's history and in `ps`.
 */
import { createInterface } from 'node:readline';
import { createSecureClient } from '@polymarket/client';
import { AgentTokenError, decodeAgentToken } from '@/lib/polymarket/agent-token';
import { CONFIG_FILE, homeFile, mcpHome } from './paths.js';
import { DEFAULT_CONFIG } from './config.js';
import { credentialsPath, saveCredentials, type StoredCredentials } from './credentials.js';
import { ensureDir, fileMode, writeJsonFile } from './fs-util.js';
import { maskAddress, redact, registerSecret } from './redact.js';
import { sealedSigner } from './venue.js';

const LABEL = 'PerpsX MCP (web-issued agent key)';

function out(message: string): void {
  process.stdout.write(`${redact(message)}\n`);
}

function fail(message: string): never {
  process.stderr.write(`${redact(message)}\n`);
  process.exit(1);
}

/** Prompt only when stdin is a terminal; a pipe is read straight through. */
async function readTokenFromStdin(): Promise<string> {
  if (process.stdin.isTTY) {
    process.stderr.write('Paste the token from the PerpsX web app, then press Enter:\n');
  }
  const reader = createInterface({ input: process.stdin });
  try {
    for await (const line of reader) {
      const trimmed = line.trim();
      if (trimmed) return trimmed;
    }
  } finally {
    reader.close();
  }
  return '';
}

async function main(): Promise<void> {
  const fromArgs = process.argv.slice(2).filter((arg) => !arg.startsWith('-')).join('').trim();
  const token = fromArgs || (await readTokenFromStdin());
  if (!token) {
    fail(
      'No token given.\n\n'
        + 'Open the PerpsX web app, go to /agent, generate an agent key, then run:\n'
        + '  npm run login -w @polyperp/mcp -- ‹token›\n\n'
        + 'Prefix the command with a space, or leave the token off and paste it when prompted, '
        + 'so it stays out of your shell history.',
    );
  }
  // Before anything can go wrong and be reported.
  registerSecret(token);

  let payload;
  try {
    payload = decodeAgentToken(token);
  } catch (error) {
    if (error instanceof AgentTokenError) fail(error.message);
    throw error;
  }
  registerSecret(payload.perps.privateKey);
  registerSecret(payload.perps.secret);
  registerSecret(payload.clob.secret);
  registerSecret(payload.clob.passphrase);

  const expiresAt = payload.perps.expiresAt;
  if (expiresAt <= Date.now()) {
    fail(
      `This token's trading key expired ${new Date(expiresAt).toISOString()}.\n\n`
        + 'Generate a new one at /agent in the PerpsX web app. Nothing has been saved.',
    );
  }

  out(`Account:  ${payload.account.wallet} (walletType ${payload.account.walletType})`);
  out(`Signer:   ${payload.account.signer}`);
  out(`Key:      ${maskAddress(payload.perps.proxy)}, expires ${new Date(expiresAt).toISOString()}`);
  out(`Home:     ${mcpHome()}`);
  out('');

  const credentials: StoredCredentials = {
    version: 1,
    account: {
      signer: payload.account.signer,
      wallet: payload.account.wallet,
      walletType: payload.account.walletType,
    },
    clob: payload.clob,
    perps: payload.perps,
    label: LABEL,
    createdAt: Date.now(),
  };

  // Prove the credential works before writing it, exactly as `authorize` does.
  // A sealed signer cannot sign, so this verifies the stored CLOB credentials
  // are what let the client authenticate unattended — the property the server
  // depends on at every later start.
  out('Checking the key against Polymarket…');
  let session;
  try {
    const client = await createSecureClient({
      signer: sealedSigner(credentials.account.signer),
      wallet: credentials.account.wallet,
      credentials: credentials.clob as never,
    });
    const resolved = String(client.account.wallet).toLowerCase();
    if (resolved !== credentials.account.wallet.toLowerCase()) {
      fail(
        `Polymarket resolved this token to account ${maskAddress(resolved)}, not the `
          + `${maskAddress(credentials.account.wallet)} it claims. Nothing has been saved.`,
      );
    }
    session = await client.openPerpsSession({ credentials: credentials.perps as never });
    await session.fetchPortfolio();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // The sealed signer refusing to sign means the SDK fell back to asking for a
    // typed-data signature, which it only does when the token's CLOB
    // credentials were not accepted. Say that, rather than passing on a message
    // about a missing wallet key that reads like a misconfiguration here.
    if (/cannot sign typed data|holds no wallet key/i.test(message)) {
      fail(
        'Polymarket did not accept the API credentials in this token, so it asked for a wallet '
          + 'signature that this server deliberately cannot give.\n\n'
          + 'Generate a fresh token at /agent in the PerpsX web app. Nothing has been saved.',
      );
    }
    if (/expired|unauthor|forbidden|invalid/i.test(message)) {
      fail(
        `Polymarket rejected this token: ${message}\n\n`
          + 'It may have been revoked, or already replaced by a newer one. Generate a new token at /agent. '
          + 'Nothing has been saved.',
      );
    }
    fail(`Could not verify the token with Polymarket: ${message}\n\nNothing has been saved.`);
  } finally {
    await session?.close().catch(() => {});
  }

  ensureDir(mcpHome());
  saveCredentials(credentials);

  const configPath = homeFile(CONFIG_FILE);
  const hadConfig = fileMode(configPath) !== null;
  if (!hadConfig) writeJsonFile(configPath, DEFAULT_CONFIG);

  out('');
  out(`Saved:    ${credentialsPath()} (mode 0600)`);
  out(
    hadConfig
      ? `Risk limits left as they are: ${configPath}`
      : `Wrote conservative starting limits to ${configPath} — review them before letting an agent trade.`,
  );
  out('');
  out('Add this server to your agent (Claude Code example):');
  out(`  claude mcp add perpsx -- node ${new URL('./index.mjs', import.meta.url).pathname}`);
  out('');
  out('The token is now on disk in that one file and nowhere else. Clear it from your');
  out('clipboard and your shell history. Revoke this key any time at /agent.');
}

main().catch((error: unknown) => {
  process.stderr.write(`${redact(error instanceof Error ? error.stack ?? error.message : String(error))}\n`);
  process.exit(1);
});
