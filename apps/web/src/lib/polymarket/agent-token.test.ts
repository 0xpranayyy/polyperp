import { describe, expect, it } from 'vitest';
import {
  AGENT_TOKEN_PREFIX,
  AgentTokenError,
  decodeAgentToken,
  encodeAgentToken,
  type AgentTokenPayload,
} from './agent-token';

const payload: AgentTokenPayload = {
  account: {
    signer: '0x1111111111111111111111111111111111111111',
    wallet: '0x2222222222222222222222222222222222222222',
    walletType: 3,
  },
  clob: { key: 'clob-key', secret: 'clob-secret', passphrase: 'clob-passphrase' },
  perps: {
    proxy: '0x3333333333333333333333333333333333333333',
    privateKey: `0x${'ab'.repeat(32)}`,
    secret: 'perps-secret',
    expiresAt: 1_800_000_000_000,
  },
};

/** Re-encode a payload after mutating the decoded JSON, to build malformed cases. */
function tokenWith(mutate: (root: Record<string, unknown>) => void): string {
  const root = JSON.parse(JSON.stringify({ v: 1, ...payload })) as Record<string, unknown>;
  mutate(root);
  const json = JSON.stringify(root);
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const body = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return AGENT_TOKEN_PREFIX + body;
}

describe('agent token', () => {
  it('round-trips every field', () => {
    expect(decodeAgentToken(encodeAgentToken(payload))).toEqual(payload);
  });

  it('is a single line with no characters needing escaping', () => {
    const token = encodeAgentToken(payload);
    expect(token).toMatch(/^pxa1_[A-Za-z0-9_-]+$/);
  });

  it('tolerates surrounding whitespace from a copy-paste', () => {
    expect(decodeAgentToken(`  ${encodeAgentToken(payload)}\n`)).toEqual(payload);
  });

  it.each([
    ['empty', ''],
    ['whitespace only', '   '],
    ['no prefix', 'eyJ2IjoxfQ'],
    ['wrong prefix', 'pxa2_eyJ2IjoxfQ'],
    ['prefix only', AGENT_TOKEN_PREFIX],
    ['not base64url', `${AGENT_TOKEN_PREFIX}not valid!!`],
    ['not JSON', `${AGENT_TOKEN_PREFIX}bm90IGpzb24`],
  ])('rejects a token that is %s', (_label, token) => {
    expect(() => decodeAgentToken(token)).toThrow(AgentTokenError);
  });

  it('rejects a JSON array rather than treating it as an object', () => {
    const body = btoa('[1,2,3]').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    expect(() => decodeAgentToken(AGENT_TOKEN_PREFIX + body)).toThrow(AgentTokenError);
  });

  it('rejects a future version instead of guessing at its shape', () => {
    expect(() => decodeAgentToken(tokenWith((r) => { r.v = 2; }))).toThrow(/different version/i);
  });

  it.each(['account', 'clob', 'perps'])('rejects a token missing its %s section', (field) => {
    expect(() => decodeAgentToken(tokenWith((r) => { delete r[field]; }))).toThrow(new RegExp(`"${field}" section`));
  });

  it.each([
    ['signer', 'account'],
    ['wallet', 'account'],
    ['proxy', 'perps'],
  ])('rejects a malformed %s address', (field, parent) => {
    expect(() => decodeAgentToken(tokenWith((r) => {
      (r[parent] as Record<string, unknown>)[field] = '0xnope';
    }))).toThrow(/expected form/i);
  });

  it('rejects a private key that is not 32 bytes', () => {
    expect(() => decodeAgentToken(tokenWith((r) => {
      (r.perps as Record<string, unknown>).privateKey = '0xabcd';
    }))).toThrow(/expected form/i);
  });

  it.each(['key', 'secret', 'passphrase'])('rejects an empty clob %s', (field) => {
    expect(() => decodeAgentToken(tokenWith((r) => {
      (r.clob as Record<string, unknown>)[field] = '';
    }))).toThrow(new RegExp(`"${field}"`));
  });

  it.each([-1, 4, 1.5, Number.NaN])('rejects walletType %s', (walletType) => {
    expect(() => decodeAgentToken(tokenWith((r) => {
      (r.account as Record<string, unknown>).walletType = walletType;
    }))).toThrow(/account type/i);
  });

  it.each([0, -1, 1.5])('rejects expiresAt %s', (expiresAt) => {
    expect(() => decodeAgentToken(tokenWith((r) => {
      (r.perps as Record<string, unknown>).expiresAt = expiresAt;
    }))).toThrow(/expiry/i);
  });

  it('accepts an already-expired token, leaving expiry to the caller', () => {
    // Expiry is a live decision the server makes against its own clock, with its
    // own skew allowance; the parser only guarantees the field is usable.
    const expired = { ...payload, perps: { ...payload.perps, expiresAt: 1 } };
    expect(decodeAgentToken(encodeAgentToken(expired)).perps.expiresAt).toBe(1);
  });

  it('never repeats secret material in a rejection message', () => {
    const token = tokenWith((r) => {
      (r.perps as Record<string, unknown>).proxy = 'not-an-address';
    });
    try {
      decodeAgentToken(token);
      throw new Error('expected a rejection');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      expect(message).not.toContain(payload.perps.privateKey);
      expect(message).not.toContain(payload.perps.secret);
      expect(message).not.toContain(payload.clob.secret);
      expect(message).not.toContain(payload.clob.passphrase);
      expect(message).not.toContain(token);
    }
  });
});
