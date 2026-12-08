/**
 * Append-only local audit log: one JSON line per write attempt and per
 * outcome, so "what did the agent actually do" is answerable after the fact
 * even when a tool result was lost or a process died mid-order.
 *
 * Every line goes through `redact`, and the log is opened 0600. It is never
 * read back by a tool, so nothing in it can re-enter a model's context.
 */
import { AUDIT_FILE, homeFile } from './paths.js';
import { appendLine } from './fs-util.js';
import { redact, redactValue } from './redact.js';

export type AuditPhase = 'attempt' | 'refused' | 'ok' | 'error' | 'unconfirmed';

export type AuditEntry = {
  ts: string;
  tool: string;
  phase: AuditPhase;
  /** Correlates the attempt line with its outcome line. */
  attemptId: string;
  clientOrderId?: string;
  detail?: string;
  params?: unknown;
};

let sink: (entry: AuditEntry) => void = (entry) => {
  appendLine(homeFile(AUDIT_FILE), JSON.stringify(entry));
};

/** Tests redirect the log instead of writing to the real home directory. */
export function setAuditSink(next: ((entry: AuditEntry) => void) | null): void {
  sink = next ?? ((entry) => appendLine(homeFile(AUDIT_FILE), JSON.stringify(entry)));
}

export function auditPath(): string {
  return homeFile(AUDIT_FILE);
}

export function newAttemptId(): string {
  return `a_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function audit(entry: Omit<AuditEntry, 'ts'>): void {
  const line: AuditEntry = {
    ts: new Date().toISOString(),
    ...entry,
    ...(entry.detail === undefined ? {} : { detail: redact(entry.detail) }),
    ...(entry.params === undefined ? {} : { params: redactValue(entry.params) }),
  };
  try {
    sink(line);
  } catch {
    // A log that cannot be written must not take a cancel or a close with it.
    // The failure is visible on stderr; the trade decision is not changed by it.
    process.stderr.write(`[perpsx-mcp] audit write failed for ${entry.tool}\n`);
  }
}
