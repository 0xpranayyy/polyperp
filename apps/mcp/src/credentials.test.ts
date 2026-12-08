import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { chmodSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  EXPIRY_SKEW_MS,
  EXPIRY_WARNING_MS,
  assertSessionLive,
  credentialsPath,
  loadCredentials,
  parseCredentials,
  saveCredentials,
  summarize,
  type StoredCredentials,
} from './credentials.js';
import { SessionExpiredError, ToolError } from './errors.js';
import { clearRegisteredSecrets, redact, registerSecret } from './redact.js';

const SIGNER = '0x1111111111111111111111111111111111111111';
const WALLET = '0x2222222222222222222222222222222222222222';
const PROXY = '0x3333333333333333333333333333333333333333';
const SESSION_KEY = `0x${'ab'.repeat(32)}`;
const SESSION_SECRET = 'c2Vzc2lvbi1zZWNyZXQtdmFsdWU=';

function credentials(expiresAt: number): StoredCredentials {
  return {
    version: 1,
    account: { signer: SIGNER, wallet: WALLET, walletType: 3 },
    clob: { key: '11111111-2222-3333-4444-555555555555', secret: 'Y2xvYi1zZWNyZXQ=', passphrase: 'f'.repeat(64) },
    perps: { proxy: PROXY, privateKey: SESSION_KEY, secret: SESSION_SECRET, expiresAt },
    label: 'PerpsX MCP (agent trading)',
    createdAt: Date.UTC(2026, 11, 1),
  };
}

let dir: string;
const NOW = Date.UTC(2026, 11, 8, 12, 0, 0);

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'perpsx-mcp-creds-'));
  process.env.PERPSX_MCP_HOME = dir;
  clearRegisteredSecrets();
});

afterEach(() => {
  delete process.env.PERPSX_MCP_HOME;
  rmSync(dir, { recursive: true, force: true });
  clearRegisteredSecrets();
});

function refusal(run: () => unknown): ToolError {
  try {
    run();
  } catch (error) {
    if (error instanceof ToolError) return error;
    throw error;
  }
  throw new Error('expected a refusal');
}

describe('credential file', () => {
  it('lives outside the repository, under the configured home', () => {
    expect(credentialsPath()).toBe(join(dir, 'credentials.json'));
  });

  it('is written owner-read-write only', () => {
    saveCredentials(credentials(NOW + 86_400_000));
    expect(statSync(credentialsPath()).mode & 0o777).toBe(0o600);
  });

  it('round-trips through disk', () => {
    const saved = credentials(NOW + 86_400_000);
    saveCredentials(saved);
    expect(loadCredentials()).toEqual(saved);
  });

  it('refuses a file other users can read instead of using it', () => {
    saveCredentials(credentials(NOW + 86_400_000));
    chmodSync(credentialsPath(), 0o644);
    const error = refusal(() => loadCredentials());
    expect(error.code).toBe('not_authorized');
    expect(error.message).toContain('chmod 600');
  });

  it('points at the authorize command when there is no file at all', () => {
    const error = refusal(() => loadCredentials());
    expect(error.code).toBe('not_authorized');
    expect(error.message).toContain('npm run authorize');
  });

  it('rejects a malformed file without echoing its contents', () => {
    writeFileSync(credentialsPath(), JSON.stringify({ version: 1, perps: { privateKey: SESSION_KEY } }), { mode: 0o600 });
    const error = refusal(() => loadCredentials());
    expect(error.code).toBe('not_authorized');
    expect(error.message).not.toContain(SESSION_KEY);
    expect(error.message).not.toContain('ab'.repeat(8));
  });

  it('rejects an unparseable file', () => {
    writeFileSync(credentialsPath(), 'not json', { mode: 0o600 });
    expect(refusal(() => loadCredentials()).code).toBe('not_authorized');
  });

  it('rejects an address that is not an address', () => {
    expect(() => parseCredentials({ ...credentials(NOW + 1000), account: { signer: 'nope', wallet: WALLET, walletType: 3 } })).toThrow(ToolError);
  });

  it('accepts every wallet type the venue uses (0 EOA, 1 proxy, 2 safe, 3 deposit wallet)', () => {
    for (const walletType of [0, 1, 2, 3]) {
      expect(() => parseCredentials({ ...credentials(NOW + 1000), account: { signer: SIGNER, wallet: WALLET, walletType } })).not.toThrow();
    }
    expect(() => parseCredentials({ ...credentials(NOW + 1000), account: { signer: SIGNER, wallet: WALLET, walletType: 4 } })).toThrow();
  });

  it('registers its secrets so they cannot reach a log or an error', () => {
    saveCredentials(credentials(NOW + 86_400_000));
    loadCredentials();
    const leak = `venue said: {"privateKey":"${SESSION_KEY}","secret":"${SESSION_SECRET}"}`;
    const scrubbed = redact(leak);
    expect(scrubbed).not.toContain(SESSION_KEY);
    expect(scrubbed).not.toContain(SESSION_SECRET);
    expect(scrubbed).toContain('[redacted]');
  });
});

describe('summary returned to a model', () => {
  it('carries the account and the expiry, and no key material', () => {
    const summary = summarize(credentials(NOW + 2 * 86_400_000), NOW);
    expect(summary).toMatchObject({ signer: SIGNER, wallet: WALLET, walletType: 3, expired: false, expiringSoon: false });
    expect(JSON.stringify(summary)).not.toContain(SESSION_KEY);
    expect(JSON.stringify(summary)).not.toContain(SESSION_SECRET);
    expect(JSON.stringify(summary)).not.toContain(PROXY);
  });

  it('flags the last hour before expiry', () => {
    expect(summarize(credentials(NOW + EXPIRY_WARNING_MS - 1), NOW).expiringSoon).toBe(true);
    expect(summarize(credentials(NOW + EXPIRY_WARNING_MS + 1), NOW).expiringSoon).toBe(false);
  });
});

describe('expired session', () => {
  it('passes while the session is live', () => {
    expect(() => assertSessionLive(credentials(NOW + 3_600_000), NOW)).not.toThrow();
  });

  it('refuses once past the expiry, and says re-authorise', () => {
    const expiresAt = NOW - 1;
    let caught: unknown;
    try {
      assertSessionLive(credentials(expiresAt), NOW);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(SessionExpiredError);
    const error = caught as SessionExpiredError;
    expect(error.code).toBe('session_expired');
    expect(error.message).toContain('expired at');
    expect(error.message).toContain('npm run authorize');
    expect(error.message).toContain('never opens a new trading session by itself');
    expect(error.data).toMatchObject({ expiresAt: new Date(expiresAt).toISOString() });
  });

  it('treats the final skew window as already expired, rather than racing the clock', () => {
    expect(() => assertSessionLive(credentials(NOW + EXPIRY_SKEW_MS), NOW)).toThrow(SessionExpiredError);
    expect(() => assertSessionLive(credentials(NOW + EXPIRY_SKEW_MS + 1), NOW)).not.toThrow();
    expect(summarize(credentials(NOW + EXPIRY_SKEW_MS), NOW).expired).toBe(true);
  });

  it('reports expiry rather than opening a signing flow, however long it has been dead', () => {
    expect(() => assertSessionLive(credentials(NOW - 30 * 86_400_000), NOW)).toThrow(SessionExpiredError);
  });
});

describe('redaction', () => {
  it('scrubs a bare private key anywhere in a string', () => {
    expect(redact(`error at key ${SESSION_KEY} in request`)).toBe('error at key [redacted] in request');
  });

  it('scrubs labelled secrets even when the value was never registered', () => {
    expect(redact('{"passphrase":"abcdef123456"}')).not.toContain('abcdef123456');
  });

  it('scrubs a registered secret of any shape', () => {
    registerSecret('a-plain-shared-secret');
    expect(redact('sent a-plain-shared-secret upstream')).toBe('sent [redacted] upstream');
  });

  it('leaves ordinary text and addresses alone', () => {
    expect(redact(`order 1234 on BTC-USD for ${WALLET}`)).toBe(`order 1234 on BTC-USD for ${WALLET}`);
  });
});
