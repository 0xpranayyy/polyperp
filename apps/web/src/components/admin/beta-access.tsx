'use client';

import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, RefreshCw, Users } from 'lucide-react';
import { Button, Card, Input } from '@/components/ui';
import { pushToast } from '@/lib/toast-store';

type User = { id: string; createdAt: string; lastSeenAt: string; status: string | null; source: string | null; allowance: number; used: number };
type Invite = { id: number; maxRedemptions: number; redeemed: number; expiresAt: string | null; disabled: boolean; createdAt: string };
type Data = { mode: 'INVITE_ONLY' | 'PUBLIC'; role: 'operator' | 'viewer'; users: User[]; invites: Invite[] };

function CopyCode({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return <Button size="sm" variant="secondary" onClick={async () => { await navigator.clipboard.writeText(code); setCopied(true); window.setTimeout(() => setCopied(false), 1600); }}><Copy size={13} aria-hidden="true" />{copied ? 'Copied' : 'Copy code'}</Button>;
}

export function BetaAccessPanel() {
  const [data, setData] = useState<Data | null>(null);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');
  const [maxRedemptions, setMaxRedemptions] = useState('1');
  const [expiresAt, setExpiresAt] = useState('');
  const [userId, setUserId] = useState('');
  const [allowance, setAllowance] = useState('0');
  const [newCode, setNewCode] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    const response = await fetch('/api/admin/beta', { cache: 'no-store', credentials: 'same-origin' });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`);
    setData(body);
  }, []);
  useEffect(() => { void load().catch((e) => setError(e instanceof Error ? e.message : 'Could not load beta access.')); }, [load]);

  const act = async (action: string, extra: Record<string, unknown> = {}) => {
    if (!reason.trim() || reason.trim().length < 5) { setError('Add a reason of at least 5 characters; it is saved to the audit log.'); return; }
    setBusy(true); setError(''); setNewCode('');
    try {
      const response = await fetch('/api/admin/beta', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, reason, ...extra }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`);
      if (typeof body.invite?.code === 'string') setNewCode(body.invite.code);
      if (typeof body.allowance?.code === 'string') setNewCode(body.allowance.code);
      setReason('');
      await load();
      pushToast('Beta access updated.', 'success');
    } catch (e) { setError(e instanceof Error ? e.message : 'The change could not be saved.'); }
    finally { setBusy(false); }
  };

  const canAct = data?.role === 'operator' && !busy;
  const accessError = error === 'forbidden'
    ? 'This wallet has viewer access. Invite creation and access changes require an operator wallet.'
    : error === 'sign_in_required'
      ? 'Sign in with an allowlisted team wallet to manage beta access.'
      : error === 'not_found'
        ? 'Admin access is not configured on this server.'
        : error === 'beta_unavailable'
          ? 'Beta access data could not be loaded. Check that the beta database migration is applied, then retry.'
          : error;
  return <div className="space-y-4">
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="text-sm font-semibold">Beta access · {data?.mode === 'PUBLIC' ? 'Public' : 'Invite only'}</h2><p className="mt-1 text-xs text-text-muted">Codes give access only. They do not award points, tokens, commissions or rewards.</p></div>
        <Button size="sm" variant="ghost" onClick={() => void load().catch((e) => setError(e.message))}><RefreshCw size={13} aria-hidden="true" />Refresh</Button>
      </div>
      {!data && !error && <p role="status" className="rounded-xl border border-white/[0.08] bg-white/[0.025] px-3 py-2 text-xs text-text-muted">Loading beta access controls…</p>}
      {data?.role && <p className="text-[11px] text-text-dim">Signed-in role: <span className="font-medium text-white">{data.role === 'operator' ? 'Operator · can manage access' : 'Viewer · read only'}</span></p>}
      {data?.role === 'viewer' && <p className="rounded-xl border border-amber-300/20 bg-amber-300/[0.05] px-3 py-2.5 text-xs leading-5 text-amber-100/80">This wallet can view the team dashboard, but it cannot create or manage invite codes. An operator must add it to the server&apos;s <span className="font-mono">OPERATOR_ADDRESSES</span> setting.</p>}
      {error && <p role="alert" className="rounded-xl border border-red/20 bg-red/[0.05] px-3 py-2.5 text-xs leading-5 text-red">{accessError}</p>}
      {data?.role === 'operator' && data.mode === 'PUBLIC' && <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" disabled={!canAct} onClick={() => void act('set_mode', { mode: 'INVITE_ONLY' })}>Restore invite-only access</Button>
      </div>}
      <p className="text-[11px] leading-5 text-text-dim">New access is controlled by private invite codes. Public access cannot be enabled from this screen.</p>
      {data?.role === 'operator' && <Input label="Audit reason for the next change (required)" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why is this access change needed?" />}
    </Card>

    <Card className="space-y-3">
      <div><h2 className="text-sm font-semibold">Create private invite</h2><p className="mt-1 text-xs text-text-muted">Send codes privately. Each successful redemption grants one PerpsX account access.</p></div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input label="Maximum redemptions" type="number" min="1" max="10000" value={maxRedemptions} onChange={(e) => setMaxRedemptions(e.target.value)} />
        <Input label="Expires at (optional)" type="datetime-local" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" loading={busy} disabled={!canAct || reason.trim().length < 5 || !Number.isInteger(Number(maxRedemptions)) || Number(maxRedemptions) < 1 || Number(maxRedemptions) > 10000} onClick={() => void act('create_invite', { maxRedemptions: Number(maxRedemptions), expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null })}>Create invite code</Button>
        {data?.role !== 'operator' && <span className="text-[11px] text-text-dim">Operator access is required.</span>}
        {data?.role === 'operator' && reason.trim().length < 5 && <span className="text-[11px] text-text-dim">Enter an audit reason above to enable this action.</span>}
      </div>
      {newCode && <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-lime-300/20 bg-lime-300/[0.05] px-3 py-3"><div><p className="text-[11px] text-text-muted">New invite link · copy now</p><p className="mt-1 break-all font-mono text-sm text-lime-100">{typeof window !== 'undefined' ? `${window.location.origin}/invite?code=${newCode}` : newCode}</p></div><CopyCode code={`${typeof window !== 'undefined' ? window.location.origin : ''}/invite?code=${newCode}`} /></div>}
      <ul className="divide-y divide-border">{(data?.invites ?? []).map((invite) => <li key={invite.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs"><span>Invite #{invite.id} · {invite.redeemed}/{invite.maxRedemptions} used · {invite.disabled ? 'Disabled' : 'Active'}{invite.expiresAt ? ` · expires ${new Date(invite.expiresAt).toLocaleString()}` : ''}</span>{data?.role === 'operator' && !invite.disabled && <Button size="sm" variant="ghost" disabled={!canAct} onClick={() => void act('disable_invite', { id: invite.id })}>Disable</Button>}</li>)}</ul>
    </Card>

    <Card className="space-y-3">
      <div className="flex items-center gap-2"><Users size={15} aria-hidden="true" /><h2 className="text-sm font-semibold">Grant access or referral allowance</h2></div>
      <p className="text-xs leading-5 text-text-muted">Use the internal PerpsX user ID shown below. A referral allowance lets an admitted user invite that many new accounts; it carries no incentive.</p>
      <Input label="Internal user ID" value={userId} onChange={(e) => setUserId(e.target.value)} placeholder="UUID from the user list" />
      <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
        <Input label="Total referral allowance" type="number" min="0" max="100" value={allowance} onChange={(e) => setAllowance(e.target.value)} />
        {data?.role === 'operator' && <div className="flex items-end"><Button size="sm" variant="secondary" disabled={!canAct || !userId} onClick={() => void act('grant_access', { userId })}>Grant access</Button></div>}
        {data?.role === 'operator' && <div className="flex items-end"><Button size="sm" variant="secondary" disabled={!canAct || !userId} onClick={() => void act('set_allowance', { userId, allowance: Number(allowance) })}>Save allowance</Button></div>}
      </div>
      {error && <p role="alert" className="text-xs text-red">{error}</p>}
      <div className="max-h-80 overflow-auto rounded-xl border border-border">
        <table className="w-full min-w-[720px] text-left text-xs"><thead className="sticky top-0 bg-surface text-text-dim"><tr>{['Internal user ID', 'Access', 'Source', 'Referrals', 'Last seen', 'Action'].map((label) => <th key={label} className="px-3 py-2 font-medium">{label}</th>)}</tr></thead><tbody className="divide-y divide-border">{(data?.users ?? []).map((user) => <tr key={user.id}><td className="px-3 py-2 font-mono">{user.id}</td><td className="px-3 py-2">{user.status ?? 'No access'}</td><td className="px-3 py-2">{user.source ?? '—'}</td><td className="px-3 py-2">{user.used}/{user.allowance}</td><td className="px-3 py-2">{new Date(user.lastSeenAt).toLocaleString()}</td><td className="px-3 py-2">{data?.role === 'operator' && <div className="flex gap-1">{user.status !== 'active' && <Button size="sm" variant="ghost" disabled={!canAct} onClick={() => { setUserId(user.id); void act('grant_access', { userId: user.id }); }}>Grant</Button>}{user.status === 'active' && <Button size="sm" variant="ghost" disabled={!canAct} onClick={() => { setUserId(user.id); if (reason.trim().length >= 5) void act('revoke_access', { userId: user.id }); else setError('Enter an audit reason above, then revoke this user.'); }}>Revoke</Button>}</div>}</td></tr>)}</tbody></table>
      </div>
      <div className="flex items-center gap-1 text-[11px] text-text-dim"><Check size={12} aria-hidden="true" />Operator changes are recorded in the existing audit log.</div>
    </Card>
  </div>;
}
