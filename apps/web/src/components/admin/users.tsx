'use client';

import { useCallback, useEffect, useState } from 'react';
import clsx from 'clsx';
import { Ban, CheckCircle2, Copy, Download, ExternalLink, Search, ShieldCheck } from 'lucide-react';
import { downloadCsv } from '@/lib/csv';
import { fmtUsd } from '@/lib/format-market';
import { pushToast } from '@/lib/toast-store';
import { Button, Card, Input, Skeleton, Tabs } from '@/components/ui';
import { Dialog } from '@/components/ui/dialog';
import { ERROR_TEXT, Section, shortAddr, teamAction, timeAgo } from './shared';

type Filter = 'all' | 'active7d' | 'new7d' | 'traders' | 'restricted';
type Sort = 'last_seen' | 'first_seen' | 'volume' | 'orders' | 'points';
interface UserRow {
  address: string; firstSeen: string | null; lastSeen: string | null; orders: number; failed: number; fills: number; volume: number;
  deposits: number; withdrawals: number; verified: boolean; points: number | null; email: 'verified' | 'pending' | null;
  restricted: { reason: string; by: string; at: string } | null; notes: number;
}
interface Profile {
  summary: UserRow | null;
  events: { at: string; type: string; source: 'browser_reported' | 'app_server'; market: string | null; side: string | null; notionalUsd: number | null; reason: string | null; verified: boolean }[];
  rewards: { referralCode: string; referredBy: string | null; joinedAt: string; points: number; streak: number; ledger: { at: string; kind: string; points: number; label: string | null }[] } | null;
  email: { masked: string; verified: boolean } | null;
  syncedKeys: string[];
  notes: { at: string; author: string; body: string }[];
  audit: { at: string; actor: string; action: string; detail: Record<string, unknown> }[];
}

const PAGE = 50;
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' }, { id: 'active7d', label: 'Active 7d' }, { id: 'new7d', label: 'New 7d' },
  { id: 'traders', label: 'Reported traders' }, { id: 'restricted', label: 'Restricted' },
];

export function UsersPanel({ role, openAddress, onOpen }: { role: 'operator' | 'viewer'; openAddress: string | null; onOpen: (a: string | null) => void }) {
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>('last_seen');
  const [page, setPage] = useState(0);
  const [data, setData] = useState<{ rows: UserRow[]; total: number; available: boolean } | null>(null);

  const load = useCallback(async () => {
    const params = new URLSearchParams({ q: query, filter, sort, limit: String(PAGE), offset: String(page * PAGE) });
    const res = await fetch(`/api/admin/users?${params}`, { cache: 'no-store', credentials: 'same-origin' }).catch(() => null);
    if (res?.ok) setData(await res.json());
  }, [query, filter, sort, page]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { const t = setTimeout(() => { setPage(0); setQuery(q.trim()); }, 300); return () => clearTimeout(t); }, [q]);

  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE)) : 1;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="relative min-w-[240px] flex-1">
          <Search aria-hidden="true" size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-dim" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search wallet address" aria-label="Search wallet address"
            className="h-9 w-full rounded-[var(--radius-control)] border border-white/[0.09] bg-white/[0.03] pl-8 pr-3 font-data text-sm focus:border-brand/50 focus:outline-none" />
        </div>
        <Tabs size="sm" label="Filter" tabs={FILTERS} active={filter} onChange={(id) => { setPage(0); setFilter(id as Filter); }} />
        <label className="flex items-center gap-2 text-xs text-text-muted">Sort
          <select value={sort} onChange={(e) => { setPage(0); setSort(e.target.value as Sort); }} className="h-8 rounded-md border border-white/[0.09] bg-black px-2 text-xs text-white focus-ring">
            <option value="last_seen">Last active</option><option value="first_seen">Newest</option><option value="volume">Volume</option><option value="orders">Orders</option><option value="points">Points</option>
          </select>
        </label>
      </div>

      <Section title={data ? `Wallets (${data.total.toLocaleString()})` : 'Wallets'} actions={data?.rows.length ? (
        <Button size="sm" variant="ghost" onClick={() => downloadCsv(`perpsx-wallets-${new Date().toISOString().slice(0, 10)}.csv`,
          ['address', 'first_seen', 'last_seen', 'reported_orders', 'reported_failures', 'reported_fills', 'reported_volume_usd_retained', 'reported_deposits_usd_retained', 'reported_withdrawals_usd_retained', 'points', 'email', 'restricted', 'restricted_reason'],
          data.rows.map((r) => [r.address, r.firstSeen ?? '', r.lastSeen ?? '', String(r.orders), String(r.failed), String(r.fills), r.volume.toFixed(2), r.deposits.toFixed(2), r.withdrawals.toFixed(2), r.points?.toFixed(2) ?? '', r.email ?? '', r.restricted ? 'yes' : 'no', r.restricted?.reason ?? '']))}>
          <Download aria-hidden="true" size={13} />CSV (this page)
        </Button>
      ) : undefined}>
        {!data ? <div className="p-4"><Skeleton className="h-48 w-full" /></div> : !data.available ? <p className="px-4 py-6 text-sm text-text-muted">The user list needs the database.</p>
          : data.rows.length === 0 ? <p className="px-4 py-8 text-center text-sm text-text-muted">No wallets match.</p> : (
          <div className="data-table-scroll">
            <table className="data-table w-full min-w-[1080px] text-xs">
              <thead className="text-text-muted">
                <tr className="border-b border-border">
                  {['Wallet', 'Last active', 'First seen', 'Reported orders', 'Reported fills', 'Reported volume', 'Reported deposits', 'Reported withdrawals', 'Points', 'Email', 'Status'].map((h, i) => (
                    <th key={h} scope="col" className={clsx('px-3 py-2 font-medium', i >= 3 && i <= 8 ? 'text-right' : 'text-left')}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="font-data tabular-nums">
                {data.rows.map((r) => (
                  <tr key={r.address} className="cursor-pointer border-b border-border/60 last:border-0 hover:bg-white/[0.03]" onClick={() => onOpen(r.address)}>
                    <td className="px-3 py-2">
                      <button type="button" className="focus-ring" onClick={(e) => { e.stopPropagation(); onOpen(r.address); }}>{shortAddr(r.address)}</button>
                      {r.verified && <CheckCircle2 aria-label="signed in at least once" size={11} className="ml-1 inline text-green" />}
                      {r.notes > 0 && <span className="ml-1.5 rounded bg-white/[0.07] px-1 text-[10px] text-text-muted">{r.notes} note{r.notes > 1 ? 's' : ''}</span>}
                    </td>
                    <td className="px-3 py-2 font-sans text-text-muted">{timeAgo(r.lastSeen)}</td>
                    <td className="px-3 py-2 font-sans text-text-dim">{timeAgo(r.firstSeen)}</td>
                    <td className="px-3 py-2 text-right">{r.orders}{r.failed > 0 && <span className="text-red"> +{r.failed}✕</span>}</td>
                    <td className="px-3 py-2 text-right">{r.fills}</td>
                    <td className="px-3 py-2 text-right">{fmtUsd(r.volume)}</td>
                    <td className="px-3 py-2 text-right">{fmtUsd(r.deposits)}</td>
                    <td className="px-3 py-2 text-right">{fmtUsd(r.withdrawals)}</td>
                    <td className="px-3 py-2 text-right">{r.points == null ? '—' : r.points.toLocaleString()}</td>
                    <td className="px-3 py-2 font-sans text-text-muted">{r.email ?? '—'}</td>
                    <td className="px-3 py-2 font-sans">{r.restricted
                      ? <span className="inline-flex items-center gap-1 rounded-md bg-red/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-red"><Ban aria-hidden="true" size={10} />Restricted</span>
                      : <span className="text-text-dim">Active</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && data.total > PAGE && (
          <div className="flex items-center justify-between border-t border-border px-4 py-2 text-xs text-text-muted">
            <span>Page {page + 1} of {pages}</span>
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Previous</Button>
              <Button size="sm" variant="ghost" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}>Next</Button>
            </div>
          </div>
        )}
        {data?.available && <p className="border-t border-border px-4 py-2 text-[11px] text-text-dim">Orders, fills, volume and funding amounts are PerpsX activity reports over retained event history, not venue-confirmed totals. Rewards points are read from the ledger.</p>}
      </Section>

      {openAddress && <UserProfileDialog address={openAddress} role={role} onClose={() => onOpen(null)} onChanged={() => void load()} />}
    </div>
  );
}

const EVENT_TEXT: Record<string, string> = {
  wallet_connected: 'Connected', session_opened: 'Session opened or resumed', session_renewed: 'Session renewed', session_failed: 'Session failed',
  invite_created: 'Invite created', invite_redeemed: 'Invite redeemed', access_granted: 'Access granted', access_revoked: 'Access revoked', rewards_joined: 'Joined Rewards',
  order_placed: 'Order submitted', order_failed: 'Order failed', order_filled: 'Fill observed', order_cancelled: 'Order cancelled',
  position_opened: 'Position opened', position_updated: 'Position changed', position_closed: 'Position closed',
  deposit_started: 'Deposit started', deposit: 'Deposit reported complete', deposit_failed: 'Deposit failed',
  withdrawal_started: 'Withdrawal started', withdrawal: 'Withdrawal reported complete', withdrawal_failed: 'Withdrawal failed',
  reward_earned: 'Rewards event reported', referral_joined: 'Referral joined', integration_health: 'Integration status reported',
};
const ACTION_TEXT: Record<string, string> = {
  wallet_restrict: 'Restricted', wallet_unrestrict: 'Restriction lifted', wallet_note: 'Note added', points_adjust: 'Points corrected',
};

function UserProfileDialog({ address, role, onClose, onChanged }: { address: string; role: 'operator' | 'viewer'; onClose: () => void; onChanged: () => void }) {
  const [p, setP] = useState<Profile | null>(null);
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  const [points, setPoints] = useState('');
  const [confirm, setConfirm] = useState<null | 'restrict' | 'unrestrict' | 'correct_points'>(null);
  const [busy, setBusy] = useState(false);
  const operator = role === 'operator';

  const load = useCallback(async () => {
    const res = await fetch(`/api/admin/users/${address}`, { cache: 'no-store', credentials: 'same-origin' }).catch(() => null);
    if (res?.ok) setP(await res.json());
  }, [address]);
  useEffect(() => { setP(null); void load(); }, [load]);

  const run = async (body: Record<string, unknown>, done: string) => {
    setBusy(true);
    const err = await teamAction(address, body);
    setBusy(false);
    if (err) { pushToast(ERROR_TEXT[err] ?? err.replace(/_/g, ' '), 'error'); return; }
    pushToast(done, 'success');
    setConfirm(null); setReason(''); setNote(''); setPoints('');
    void load(); onChanged();
  };

  const s = p?.summary;
  return (
    <Dialog open onClose={onClose} title={`Wallet ${shortAddr(address)}`} size="xl">
      {!p ? <Skeleton className="h-64 w-full" /> : (
        <div className="space-y-4 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <code className="break-all rounded-md bg-white/[0.04] px-2 py-1 font-data text-xs">{address}</code>
            <Button size="sm" variant="ghost" onClick={() => { void navigator.clipboard.writeText(address); pushToast('Address copied', 'success'); }}><Copy aria-hidden="true" size={12} />Copy</Button>
            <a className="inline-flex items-center gap-1 text-xs text-text-muted hover:text-white focus-ring" href={`https://polygonscan.com/address/${address}`} target="_blank" rel="noreferrer">Polygonscan<ExternalLink aria-hidden="true" size={11} /></a>
            {s?.restricted
              ? <span className="inline-flex items-center gap-1 rounded-md bg-red/15 px-2 py-0.5 text-[11px] font-semibold text-red"><Ban aria-hidden="true" size={11} />Restricted · {s.restricted.reason}</span>
              : <span className="inline-flex items-center gap-1 rounded-md bg-green/10 px-2 py-0.5 text-[11px] font-semibold text-green"><ShieldCheck aria-hidden="true" size={11} />Active</span>}
          </div>

          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-4">
            {[
              ['First seen', timeAgo(s?.firstSeen ?? null)], ['Last active', timeAgo(s?.lastSeen ?? null)],
              ['Reported orders', `${s?.orders ?? 0}${s?.failed ? ` (+${s.failed} failed)` : ''}`], ['Reported fills', String(s?.fills ?? 0)],
              ['Reported volume', fmtUsd(s?.volume ?? 0)], ['Reported deposits', fmtUsd(s?.deposits ?? 0)], ['Reported withdrawals', fmtUsd(s?.withdrawals ?? 0)],
              ['Rewards', p.rewards ? `${p.rewards.points.toLocaleString()} pts` : 'Not joined'],
            ].map(([k, v]) => <div key={k} className="bg-[var(--color-surface)] px-3 py-2"><dt className="text-[11px] text-text-muted">{k}</dt><dd className="font-data tabular-nums">{v}</dd></div>)}
          </dl>
          <p className="text-[11px] text-text-dim">Trading and funding figures summarize retained PerpsX activity reports; they are not Polymarket execution records or a reconciled funding ledger. Rewards points come from the stored ledger.</p>
          <p className="text-xs text-text-dim">
            Email: {p.email ? `${p.email.masked} (${p.email.verified ? 'confirmed' : 'not confirmed'})` : 'none'} · Synced: {p.syncedKeys.length ? p.syncedKeys.join(', ') : 'nothing'}
            {p.rewards && <> · Referral code {p.rewards.referralCode}{p.rewards.referredBy ? `, referred by ${shortAddr(p.rewards.referredBy)}` : ''}</>}
          </p>

          <Card className="space-y-3">
            <p className="text-xs font-semibold">Team actions {!operator && <span className="font-normal text-text-dim">(restricting and point corrections need an operator wallet)</span>}</p>
            <div className="flex flex-wrap gap-2">
              {s?.restricted
                ? <Button size="sm" variant="secondary" disabled={!operator} onClick={() => setConfirm('unrestrict')}>Lift restriction</Button>
                : <Button size="sm" variant="danger" disabled={!operator} onClick={() => setConfirm('restrict')}><Ban aria-hidden="true" size={13} />Restrict wallet</Button>}
              <Button size="sm" variant="secondary" disabled={!operator || !p.rewards} onClick={() => setConfirm('correct_points')}>Correct points</Button>
            </div>
            {confirm && (
              <div className="space-y-2 rounded-lg border border-amber-400/40 p-3">
                <p className="text-xs text-amber-200">{confirm === 'restrict'
                  ? 'Restricting stops this wallet from opening positions on PerpsX, wallet setup, Rewards, sync and email. It can still close positions, withdraw and delete its data. It does not affect trading elsewhere.'
                  : confirm === 'unrestrict' ? 'The wallet gets full access again within five minutes.'
                  : 'Adds a correction to the Rewards ledger (use a negative number to remove points). The ledger is never edited.'}</p>
                {confirm === 'correct_points' && <Input label="Points (+ or −)" inputMode="decimal" value={points} onChange={(e) => setPoints(e.target.value)} placeholder="e.g. 25 or -10" />}
                <Input label="Reason (saved in the audit log)" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={confirm === 'restrict' ? 'e.g. Wash trading with 0x12…ab' : 'e.g. Ticket #12'} />
                <div className="flex gap-2">
                  <Button size="sm" variant="danger" loading={busy} disabled={reason.trim().length < 5 || (confirm === 'correct_points' && !Number(points))}
                    onClick={() => void run(confirm === 'correct_points' ? { action: confirm, points: Number(points), reason } : { action: confirm, reason },
                      confirm === 'restrict' ? 'Wallet restricted' : confirm === 'unrestrict' ? 'Restriction lifted' : 'Points corrected')}>
                    Confirm
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setConfirm(null)}>Cancel</Button>
                </div>
              </div>
            )}
            <label className="block text-xs text-text-muted">Internal note (visible to the team only)
              <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={2000}
                className="mt-1 w-full rounded-[var(--radius-control)] border border-white/[0.09] bg-white/[0.03] px-3 py-2 text-sm text-white focus:border-brand/50 focus:outline-none" placeholder="e.g. Asked about a missing deposit on 12 Oct; resolved." />
            </label>
            <Button size="sm" variant="secondary" loading={busy && !confirm} disabled={!note.trim()} onClick={() => void run({ action: 'note', body: note }, 'Note saved')}>Add note</Button>
          </Card>

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <h3 className="mb-1.5 text-xs font-semibold">Activity ({p.events.length})</h3>
              <ul className="max-h-72 divide-y divide-border overflow-y-auto rounded-lg border border-border text-xs">
                {p.events.length === 0 ? <li className="px-3 py-3 text-text-muted">No activity recorded.</li> : p.events.map((e, i) => (
                  <li key={i} className="flex justify-between gap-2 px-3 py-1.5">
                    <span className="min-w-0 truncate"><span className={clsx(e.type === 'order_failed' && 'text-red')}>{EVENT_TEXT[e.type] ?? e.type}</span><span className="text-text-dim"> · {e.source === 'app_server' ? 'PerpsX server event' : 'Browser report'}</span>{e.market && <span className="text-text-muted"> · {e.market}</span>}{e.reason && <span className="text-text-dim"> · {e.reason}</span>}</span>
                    <span className="shrink-0 font-data text-text-dim">{e.notionalUsd != null ? `reported ${fmtUsd(e.notionalUsd)} · ` : ''}{timeAgo(e.at)}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="space-y-4">
              <div>
                <h3 className="mb-1.5 text-xs font-semibold">Notes ({p.notes.length})</h3>
                <ul className="max-h-32 space-y-1.5 overflow-y-auto text-xs">
                  {p.notes.length === 0 ? <li className="text-text-muted">No notes.</li> : p.notes.map((n, i) => (
                    <li key={i} className="rounded-md bg-white/[0.03] px-2.5 py-1.5"><p className="whitespace-pre-wrap">{n.body}</p><p className="mt-0.5 text-[10px] text-text-dim">{shortAddr(n.author)} · {timeAgo(n.at)}</p></li>
                  ))}
                </ul>
              </div>
              <div>
                <h3 className="mb-1.5 text-xs font-semibold">Team actions on this wallet</h3>
                <ul className="max-h-32 space-y-1 overflow-y-auto text-xs">
                  {p.audit.length === 0 ? <li className="text-text-muted">None.</li> : p.audit.map((a, i) => (
                    <li key={i} className="flex justify-between gap-2"><span className="min-w-0 truncate">{ACTION_TEXT[a.action] ?? a.action}{typeof a.detail.reason === 'string' && <span className="text-text-muted"> · {a.detail.reason}</span>}{typeof a.detail.points === 'number' && <span className="text-text-muted"> · {a.detail.points > 0 ? '+' : ''}{a.detail.points} pts</span>}</span><span className="shrink-0 text-text-dim">{shortAddr(a.actor)} · {timeAgo(a.at)}</span></li>
                  ))}
                </ul>
              </div>
            </div>
          </div>

          {p.rewards && p.rewards.ledger.length > 0 && (
            <div>
              <h3 className="mb-1.5 text-xs font-semibold">Rewards ledger (latest {p.rewards.ledger.length})</h3>
              <ul className="max-h-40 divide-y divide-border overflow-y-auto rounded-lg border border-border text-xs">
                {p.rewards.ledger.map((l, i) => (
                  <li key={i} className="flex justify-between px-3 py-1.5"><span>{l.label ?? l.kind}<span className="text-text-dim"> · {l.kind}</span></span><span className={clsx('font-data tabular-nums', l.points < 0 && 'text-red')}>{l.points > 0 ? '+' : ''}{l.points} · {timeAgo(l.at)}</span></li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}
