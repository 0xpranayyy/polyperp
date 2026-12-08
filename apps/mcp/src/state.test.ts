import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NOT_HALTED, readHalt, setHalt } from './halt.js';
import { audit, auditPath, newAttemptId, setAuditSink, type AuditEntry } from './audit.js';
import { clearRegisteredSecrets, registerSecret } from './redact.js';

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'perpsx-mcp-state-'));
  process.env.PERPSX_MCP_HOME = dir;
  setAuditSink(null);
  clearRegisteredSecrets();
});

afterEach(() => {
  delete process.env.PERPSX_MCP_HOME;
  rmSync(dir, { recursive: true, force: true });
  setAuditSink(null);
  clearRegisteredSecrets();
});

describe('halt flag', () => {
  it('reports "not halted" when no flag has ever been written', () => {
    expect(readHalt()).toEqual(NOT_HALTED);
  });

  it('survives a restart, because it is a file and not a variable', () => {
    setHalt(true, 'drawdown');
    const reread = readHalt();
    expect(reread.halted).toBe(true);
    expect(reread.reason).toBe('drawdown');
    expect(reread.at).toMatch(/^\d{4}-/);
  });

  it('can be cleared again', () => {
    setHalt(true, 'drawdown');
    setHalt(false);
    expect(readHalt().halted).toBe(false);
  });

  it('can be set from outside this process, the way a terminal would', () => {
    writeFileSync(join(dir, 'halt.json'), JSON.stringify({ halted: true, reason: 'set by hand' }));
    expect(readHalt()).toMatchObject({ halted: true, reason: 'set by hand' });
  });

  it('fails safe on a corrupt flag: a halt is always an explicit, readable fact', () => {
    writeFileSync(join(dir, 'halt.json'), 'garbage');
    expect(readHalt().halted).toBe(false);
  });

  it('only honours halted === true, not a truthy string', () => {
    writeFileSync(join(dir, 'halt.json'), JSON.stringify({ halted: 'yes' }));
    expect(readHalt().halted).toBe(false);
  });
});

describe('audit log', () => {
  const read = () =>
    readFileSync(auditPath(), 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as AuditEntry);

  it('appends one line per event and never rewrites earlier ones', () => {
    const attemptId = newAttemptId();
    audit({ tool: 'place_order', phase: 'attempt', attemptId, params: { market: 'BTC-USD', size: 0.01 } });
    audit({ tool: 'place_order', phase: 'ok', attemptId, clientOrderId: 'abc', detail: 'filled' });
    const lines = read();
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ tool: 'place_order', phase: 'attempt', attemptId });
    expect(lines[1]).toMatchObject({ phase: 'ok', clientOrderId: 'abc' });
    expect(lines[0].ts < lines[1].ts || lines[0].ts === lines[1].ts).toBe(true);
  });

  it('is written owner-only', () => {
    audit({ tool: 'halt_trading', phase: 'ok', attemptId: newAttemptId() });
    expect(statSync(auditPath()).mode & 0o777).toBe(0o600);
  });

  it('keeps credentials out of the record', () => {
    const sessionKey = `0x${'cd'.repeat(32)}`;
    registerSecret(sessionKey);
    audit({
      tool: 'place_order',
      phase: 'error',
      attemptId: newAttemptId(),
      detail: `signing failed with key ${sessionKey}`,
      params: { secret: 'super-secret-value', market: 'BTC-USD' },
    });
    const raw = readFileSync(auditPath(), 'utf8');
    expect(raw).not.toContain(sessionKey);
    expect(raw).not.toContain('super-secret-value');
    expect(raw).toContain('BTC-USD');
    expect(raw).toContain('[redacted]');
  });

  it('gives each attempt a distinct id so an outcome can be matched to its attempt', () => {
    const ids = new Set(Array.from({ length: 50 }, () => newAttemptId()));
    expect(ids.size).toBe(50);
  });

  it('does not throw when the log cannot be written', () => {
    setAuditSink(() => {
      throw new Error('disk full');
    });
    expect(() => audit({ tool: 'cancel_all', phase: 'ok', attemptId: newAttemptId() })).not.toThrow();
  });
});
