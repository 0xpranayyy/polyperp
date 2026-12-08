/**
 * The web app's token format, exercised from this server's side.
 *
 * `apps/web` writes the token and this server reads it, so a disagreement
 * between them would surface as a user pasting a token the CLI rejects. There
 * is only one implementation — this imports the very module the browser uses —
 * and these tests pin the two properties that matter here: that it runs under
 * Node at all (the `@/*` alias resolves, and it uses no browser-only API), and
 * that what the browser would produce is what this server accepts.
 */
import { describe, expect, it } from 'vitest';
import {
  AGENT_SESSION_LABEL,
  AGENT_SESSION_TTL_MS,
  AgentTokenError,
  decodeAgentToken,
  encodeAgentToken,
  type AgentTokenPayload,
} from '@/lib/polymarket/agent-token';
import { StoredCredentialsSchema } from './credentials.js';

const payload: AgentTokenPayload = {
  account: {
    signer: '0x1111111111111111111111111111111111111111',
    wallet: '0x2222222222222222222222222222222222222222',
    walletType: 3,
  },
  clob: { key: 'ck', secret: 'cs', passphrase: 'cp' },
  perps: {
    proxy: '0x3333333333333333333333333333333333333333',
    privateKey: `0x${'cd'.repeat(32)}`,
    secret: 'ps',
    expiresAt: 1_800_000_000_000,
  },
};

describe('agent token, server side', () => {
  it('round-trips under Node', () => {
    expect(decodeAgentToken(encodeAgentToken(payload))).toEqual(payload);
  });

  it('decodes to exactly what the credential file requires', () => {
    // The login command builds StoredCredentials straight from the payload, so
    // a field the schema wants but the token lacks would only fail at runtime.
    const decoded = decodeAgentToken(encodeAgentToken(payload));
    const parsed = StoredCredentialsSchema.safeParse({
      version: 1,
      account: decoded.account,
      clob: decoded.clob,
      perps: decoded.perps,
      label: AGENT_SESSION_LABEL,
      createdAt: Date.now(),
    });
    expect(parsed.success).toBe(true);
  });

  it('rejects a token the web app did not make', () => {
    expect(() => decodeAgentToken('pxa1_bm90LWEtdG9rZW4')).toThrow(AgentTokenError);
    expect(() => decodeAgentToken('hello')).toThrow(AgentTokenError);
  });

  it('agrees with Polymarket\'s ceiling on a delegated key', () => {
    expect(AGENT_SESSION_TTL_MS).toBe(7 * 24 * 60 * 60 * 1000);
  });
});
