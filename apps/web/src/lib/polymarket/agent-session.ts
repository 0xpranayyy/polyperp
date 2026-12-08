'use client';

import { useBuilderFee } from '@/lib/polymarket/builder-fee';
import {
  getActiveSession,
  listTradingSessionKeys,
  requireSecureClient,
  type TradingSessionKey,
} from '@/lib/polymarket/session';
import {
  AGENT_SESSION_LABEL,
  AGENT_SESSION_TTL_MS,
  encodeAgentToken,
} from '@/lib/polymarket/agent-token';

/**
 * Minting and revoking the delegated key an agent trades with.
 *
 * This is deliberately separate from the browser's own session. The key it
 * creates carries its own label, so it appears on its own line in Polymarket's
 * session list, is revoked on its own, and is never sacrificed when the browser
 * needs to free a proxy slot. The browser's active session is not touched:
 * `openPerpsSession` is called on the already-prepared secure client, which
 * neither replaces `activeSession` nor writes anything to browser storage.
 *
 * Exactly one agent key per account at a time. Polymarket caps an account at
 * PROXY_LIMIT labelled keys, and `slotsToFree` will not delete an agent key to
 * make room, so minting without first clearing the previous one would let a
 * handful of visits to this page exhaust the account's slots and leave the user
 * unable to open a browser session at all.
 */

/** Live keys currently held by an agent. Usually none or one. */
export async function listAgentKeys(): Promise<TradingSessionKey[]> {
  return (await listTradingSessionKeys()).filter((key) => key.agent && !key.expired);
}

/** Revoke at Polymarket, not just locally. Returns how many were actually revoked. */
export async function revokeAgentKeys(
  onProgress?: (done: number, total: number) => void,
): Promise<{ revoked: number; failed: number }> {
  const client = requireSecureClient();
  const keys = await listAgentKeys();
  let revoked = 0;
  for (const key of keys) {
    try {
      await client.revokePerpsCredentials({ proxy: key.proxy });
      revoked += 1;
    } catch {
      // Keep going: one key refusing to revoke should not strand the others.
    }
    onProgress?.(revoked, keys.length);
  }
  return { revoked, failed: keys.length - revoked };
}

export interface MintedAgentToken {
  /** The single line the user copies. Never persisted, never logged. */
  token: string;
  /** Delegated key address, for display and for matching the session list. */
  proxy: string;
  expiresAt: number;
  /** The Polymarket account the agent will trade as. */
  account: string;
}

export class AgentMintError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AgentMintError';
  }
}

/**
 * Authorise a fresh agent key and return the token for it.
 *
 * One wallet signature when there is no previous agent key, plus one more for
 * each previous key being revoked. The returned token is the only copy: it is
 * not written to storage here, and it cannot be recovered after the page is
 * closed — Polymarket hands back the delegated private key once.
 */
export async function mintAgentToken(
  onStage?: (stage: 'revoking' | 'authorising' | 'verifying') => void,
): Promise<MintedAgentToken> {
  const client = requireSecureClient();
  const active = getActiveSession();
  if (!active) throw new AgentMintError('Open your trading session first.');

  const account = String(client.account.wallet);
  const signer = String(client.account.signer);
  const walletType = Number(client.account.walletType);
  if (!Number.isInteger(walletType) || walletType < 0 || walletType > 3) {
    throw new AgentMintError('Your Polymarket account type is not one an agent can trade from.');
  }

  // Clear the previous agent key before taking another slot.
  onStage?.('revoking');
  const { failed } = await revokeAgentKeys();
  if (failed > 0) {
    throw new AgentMintError(
      'A previous agent key could not be revoked, so a new one was not created. '
      + 'Try again in a moment; nothing has changed.',
    );
  }

  // Tag the session with the PerpsX builder where it is configured. Credentials
  // do not carry attribution, so the agent re-tags on resume as well — this is
  // belt and braces, and keeps a session opened here consistent with the app.
  const builder = useBuilderFee.getState().settings?.builderAddress;

  onStage?.('authorising');
  let session;
  try {
    session = await client.openPerpsSession({
      expiresIn: AGENT_SESSION_TTL_MS,
      label: AGENT_SESSION_LABEL,
      ...(builder ? { builderAttribution: builder } : {}),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/reject|denied|cancel/i.test(message)) {
      throw new AgentMintError('You cancelled in your wallet. No agent key was created.');
    }
    if (/proxy_limit|limit reached/i.test(message)) {
      throw new AgentMintError(
        'Polymarket\'s limit of trading sessions for this account is full. '
        + 'Sign out some sessions in Settings, then try again.',
      );
    }
    if (/builder/i.test(message)) {
      // An unattributed agent key would be refused by the order gate on every
      // order, which is a worse outcome than failing here with a clear reason.
      throw new AgentMintError(
        'Polymarket would not attach PerpsX fee attribution to this key, and an '
        + 'agent cannot trade without it. No agent key was created.',
      );
    }
    throw new AgentMintError(`Polymarket could not authorise an agent key: ${message}`);
  }

  try {
    // Prove the new key really can act for this account before handing it over.
    onStage?.('verifying');
    await session.fetchPortfolio();
  } catch (error) {
    await client.revokePerpsCredentials({ proxy: session.credentials.proxy }).catch(() => {});
    await session.close().catch(() => {});
    throw new AgentMintError(
      'The new agent key could not read your account, so it has been revoked rather than shown. '
      + `${error instanceof Error ? error.message : String(error)}`,
    );
  }

  const credentials = session.credentials;
  const token = encodeAgentToken({
    account: { signer, wallet: account, walletType },
    clob: {
      key: String(client.credentials.key),
      secret: String(client.credentials.secret),
      passphrase: String(client.credentials.passphrase),
    },
    perps: {
      proxy: String(credentials.proxy),
      privateKey: String(credentials.privateKey),
      secret: String(credentials.secret),
      expiresAt: Number(credentials.expiresAt),
    },
  });

  // Closing releases this tab's stream only. The delegated key stays valid at
  // Polymarket until it expires or is revoked, which is the point of it.
  await session.close().catch(() => {});

  return {
    token,
    proxy: String(credentials.proxy),
    expiresAt: Number(credentials.expiresAt),
    account,
  };
}
