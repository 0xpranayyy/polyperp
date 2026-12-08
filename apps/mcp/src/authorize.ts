/**
 * One-time local authorisation. Run by a human, in a terminal, never by a tool.
 *
 *   PERPSX_MCP_SIGNER_KEY=0x… npm run authorize -w @polyperp/mcp
 *
 * What this does: uses the account wallet's key, once, to authorise a delegated
 * Polymarket Perps session key (max 7 days), verifies it with one authenticated
 * read, and writes it to `~/.perpsx-mcp/credentials.json` at mode 0600 together
 * with the SDK's CLOB credentials. The wallet key itself is never written
 * anywhere and is gone when this process exits.
 *
 * Why a fresh key rather than the one the PerpsX web app already holds: the web
 * app stores its credentials in IndexedDB encrypted with a non-extractable
 * AES-GCM key (see apps/web/src/lib/polymarket/credentials.ts). By design they
 * cannot leave the browser, so there is nothing to reuse. A separate key is
 * also better practice — it carries its own label, can be revoked on its own in
 * the web app's session list, and its expiry is a hard ceiling on how long an
 * agent can trade without a human in the loop.
 */
import { createSecureClient } from '@polymarket/client';
import { privateKey } from '@polymarket/client/viem';
import { privateKeyToAccount } from 'viem/accounts';
import { CONFIG_FILE, homeFile, mcpHome } from './paths.js';
import { DEFAULT_CONFIG } from './config.js';
import { credentialsPath, saveCredentials, type StoredCredentials } from './credentials.js';
import { ensureDir, fileMode, writeJsonFile } from './fs-util.js';
import { maskAddress, redact, registerSecret } from './redact.js';

const MAX_SESSION_DAYS = 7;
const LABEL = 'PerpsX MCP (agent trading)';

function out(message: string): void {
  process.stdout.write(`${redact(message)}\n`);
}

function fail(message: string): never {
  process.stderr.write(`${redact(message)}\n`);
  process.exit(1);
}

async function main(): Promise<void> {
  const key = process.env.PERPSX_MCP_SIGNER_KEY?.trim();
  if (!key) {
    fail(
      'PERPSX_MCP_SIGNER_KEY is not set.\n\n'
        + 'Run this once, with the private key of the wallet that controls the Polymarket account:\n'
        + '  PERPSX_MCP_SIGNER_KEY=0x… npm run authorize -w @polyperp/mcp\n\n'
        + 'The key is used only to authorise a delegated 7-day Perps session key. It is not stored, logged or echoed.\n'
        + 'Prefix the command with a space, or use your shell\'s secret helper, so it stays out of your history.',
    );
  }
  if (!/^0x[0-9a-fA-F]{64}$/.test(key)) {
    fail('PERPSX_MCP_SIGNER_KEY must be a 0x-prefixed 32-byte hex private key.');
  }
  registerSecret(key);

  const days = Number(process.env.PERPSX_MCP_SESSION_DAYS ?? MAX_SESSION_DAYS);
  if (!Number.isFinite(days) || days <= 0 || days > MAX_SESSION_DAYS) {
    fail(`PERPSX_MCP_SESSION_DAYS must be between 0 and ${MAX_SESSION_DAYS}.`);
  }
  const wallet = process.env.PERPSX_MCP_WALLET?.trim();
  if (wallet && !/^0x[0-9a-fA-F]{40}$/.test(wallet)) {
    fail('PERPSX_MCP_WALLET must be a 0x address.');
  }

  const signerAddress = privateKeyToAccount(key as `0x${string}`).address;
  out(`Signer:   ${signerAddress}`);
  out(`Home:     ${mcpHome()}`);
  out(`Session:  ${days} day(s), label "${LABEL}"`);
  out('');

  let client;
  try {
    client = await createSecureClient({
      signer: privateKey(key),
      // Without `wallet`, the SDK resolves this signer's Polymarket Deposit
      // Wallet — the account polymarket.com itself provisions, so balances and
      // positions line up with the real account.
      ...(wallet ? { wallet } : {}),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/deposit wallet deployment requires|relayer api key|builder api key|does not exist/i.test(message)) {
      fail(
        `This signer has no deployed Polymarket wallet yet, and that cannot be created from here: ${message}\n\n`
          + 'Open the PerpsX web app with this wallet, finish wallet setup there, then re-run this command.',
      );
    }
    fail(`Could not authenticate with Polymarket: ${message}`);
  }

  const account = client.account;
  out(`Account:  ${account.wallet} (walletType ${account.walletType})`);

  let session;
  try {
    session = await client.openPerpsSession({
      expiresIn: Math.round(days * 24 * 60 * 60 * 1000),
      label: LABEL,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/proxy_limit|limit reached/i.test(message)) {
      fail(
        `Polymarket's limit of labelled trading sessions for this account is full: ${message}\n\n`
          + 'Revoke an old session in the PerpsX web app (Settings -> trading sessions), then re-run this command.',
      );
    }
    fail(`Could not open a Perps trading session: ${message}`);
  }

  try {
    // One authenticated read proves the delegated key really can act for this
    // account, before anything is written to disk.
    await session.fetchPortfolio();
  } catch (error) {
    await session.close().catch(() => {});
    fail(`The new session key could not read the account, so it has not been saved: ${error instanceof Error ? error.message : String(error)}`);
  }

  const credentials: StoredCredentials = {
    version: 1,
    account: {
      signer: String(account.signer),
      wallet: String(account.wallet),
      walletType: Number(account.walletType),
    },
    clob: {
      key: String(client.credentials.key),
      secret: String(client.credentials.secret),
      passphrase: String(client.credentials.passphrase),
    },
    perps: {
      proxy: String(session.credentials.proxy),
      privateKey: String(session.credentials.privateKey),
      secret: String(session.credentials.secret),
      expiresAt: Number(session.credentials.expiresAt),
    },
    label: LABEL,
    createdAt: Date.now(),
  };

  ensureDir(mcpHome());
  saveCredentials(credentials);
  // Closing releases the local stream only; the delegated key stays valid at
  // Polymarket until it expires or is revoked.
  await session.close().catch(() => {});

  const configPath = homeFile(CONFIG_FILE);
  const hadConfig = fileMode(configPath) !== null;
  if (!hadConfig) writeJsonFile(configPath, DEFAULT_CONFIG);

  out('');
  out(`Saved:    ${credentialsPath()} (mode 0600)`);
  out(`Session key ${maskAddress(credentials.perps.proxy)} expires ${new Date(credentials.perps.expiresAt).toISOString()}`);
  out(
    hadConfig
      ? `Risk config left as it is: ${configPath}`
      : `Wrote conservative starting limits to ${configPath} — review them before letting an agent trade.`,
  );
  out('');
  out('Add this server to your agent (Claude Code example):');
  out(`  claude mcp add perpsx -- node ${new URL('./index.mjs', import.meta.url).pathname}`);
  out('');
  out('Nothing above contains key material. The wallet key you passed in was not stored.');
}

main().catch((error: unknown) => {
  process.stderr.write(`${redact(error instanceof Error ? error.stack ?? error.message : String(error))}\n`);
  process.exit(1);
});
