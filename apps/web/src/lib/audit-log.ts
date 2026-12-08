'use client';

export type AuditAction =
  | 'session.open'
  | 'session.resume'
  | 'session.approval_required'
  | 'session.renew'
  | 'session.auto_renew'
  | 'session.close'
  | 'order.place'
  | 'order.cancel'
  | 'margin.update'
  | 'autocancel'
  | 'order.cancel_all'
  | 'position.close'
  | 'position.tpsl'
  | 'deposit'
  | 'withdraw'
  | 'settings.update'
  | 'builder_fee'
  /** A delegated trading key was handed to an agent, or taken back. */
  | 'agent.grant'
  | 'agent.revoke';

export type AuditEntry = {
  id: string;
  ts: string;
  action: AuditAction;
  detail: string;
  wallet?: string;
  ok: boolean;
};

const STORAGE_KEY = 'perpsx:audit-log';
const MAX = 200;

export function listAudit(wallet?: string | null): AuditEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const all = JSON.parse(raw) as AuditEntry[];
    if (!wallet) return all;
    return all.filter((e) => !e.wallet || e.wallet.toLowerCase() === wallet.toLowerCase());
  } catch {
    return [];
  }
}

export function logAudit(
  action: AuditAction,
  detail: string,
  opts: { wallet?: string | null; ok?: boolean } = {},
) {
  if (typeof window === 'undefined') return;
  try {
    const entry: AuditEntry = {
      id: crypto.randomUUID(),
      ts: new Date().toISOString(),
      action,
      detail,
      wallet: opts.wallet?.toLowerCase(),
      ok: opts.ok !== false,
    };
    const prev = listAudit();
    localStorage.setItem(STORAGE_KEY, JSON.stringify([entry, ...prev].slice(0, MAX)));
  } catch {
    /* ignore quota */
  }
}

export function clearAudit(wallet?: string | null) {
  if (typeof window === 'undefined') return;
  if (!wallet) {
    localStorage.removeItem(STORAGE_KEY);
    return;
  }
  const rest = listAudit().filter((e) => e.wallet && e.wallet !== wallet.toLowerCase());
  localStorage.setItem(STORAGE_KEY, JSON.stringify(rest));
}
