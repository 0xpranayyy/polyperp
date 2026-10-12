'use client';

import { Card } from '@/components/ui';

export function Section({ title, children, actions }: { title: string; children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <Card padding={false}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-2.5">
        <h2 className="text-xs font-semibold">{title}</h2>{actions}
      </div>
      {children}
    </Card>
  );
}

export const shortAddr = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export function timeAgo(iso: string | null, now = Date.now()): string {
  if (!iso) return '—';
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 30 * 86_400) return `${Math.floor(s / 86_400)}d ago`;
  return new Date(iso).toLocaleDateString();
}

/** POST a team action; returns the error code or null. */
export async function teamAction(address: string, body: Record<string, unknown>): Promise<string | null> {
  const res = await fetch(`/api/admin/users/${address}`, {
    method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }).catch(() => null);
  if (!res) return 'network_error';
  if (res.ok) return null;
  const j = await res.json().catch(() => ({}));
  return typeof j.error === 'string' ? j.error : `http_${res.status}`;
}

export const ERROR_TEXT: Record<string, string> = {
  reason_required: 'Write a reason of at least 5 characters.',
  forbidden: 'This needs an operator wallet.',
  invalid_adjustment: 'Enter a non-zero number of points (up to 1,000,000).',
  not_restricted: 'This wallet is not restricted.',
  note_required: 'Write a note first.',
  invalid_address: 'That is not a wallet address.',
  not_joined: 'This wallet has no Rewards account.',
};
