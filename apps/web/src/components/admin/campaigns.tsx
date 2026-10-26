'use client';

import { useCallback, useEffect, useState } from 'react';
import clsx from 'clsx';
import { Mail, Plus, Send, Users as UsersIcon } from 'lucide-react';
import { pushToast } from '@/lib/toast-store';
import { Button, Card, Input, Skeleton } from '@/components/ui';
import { Dialog } from '@/components/ui/dialog';
import { Section, timeAgo } from './shared';

interface Content { title: string; intro: string; items: { title: string; body: string }[]; ctaLabel: string; ctaUrl: string }
interface Campaign {
  id: number; name: string; kind: 'broadcast' | 'automated'; segment: string; content: Content; enabled: boolean; repeatDays: number | null;
  createdBy: string; updatedAt: string; lastRunAt: string | null; sentTotal: number; failedTotal: number; audience: number;
}
interface Data { available: boolean; emailEnabled: boolean; segments: Record<string, string>; frequencyCapDays: number; optedIn: number; campaigns: Campaign[] }

const ERRORS: Record<string, string> = {
  forbidden: 'This needs an operator wallet.',
  verify_your_own_email_first: 'Confirm your own email in Settings → Alerts first; tests go only to you.',
  email_not_configured: 'Email is not configured on the server.',
  title_and_intro_required: 'Write a subject and an intro.',
  name_required: 'Give the campaign a name.',
  invalid_repeat_days: 'Repeat every 7 to 365 days, or leave it empty to send once.',
  only_automated_can_be_enabled: 'Only automated campaigns can be switched on.',
};

async function act(path: string, body: Record<string, unknown>): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const res = await fetch(path, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
  const data = res ? await res.json().catch(() => ({})) : { error: 'network_error' };
  if (!res?.ok) pushToast(ERRORS[String(data.error)] ?? String(data.error ?? 'Failed').replace(/_/g, ' '), 'error');
  return { ok: !!res?.ok, data };
}

const blank = (): Omit<Campaign, 'id' | 'createdBy' | 'updatedAt' | 'lastRunAt' | 'sentTotal' | 'failedTotal' | 'audience' | 'enabled'> => ({
  name: '', kind: 'broadcast', segment: 'all', repeatDays: null,
  content: { title: '', intro: '', items: [], ctaLabel: 'Open PerpsX', ctaUrl: 'https://www.perpsxdex.xyz/' },
});

export function CampaignsPanel({ role }: { role: 'operator' | 'viewer' }) {
  const [data, setData] = useState<Data | null>(null);
  const [editing, setEditing] = useState<Campaign | 'new' | null>(null);
  const load = useCallback(async () => {
    const res = await fetch('/api/admin/campaigns', { cache: 'no-store', credentials: 'same-origin' }).catch(() => null);
    if (res?.ok) setData(await res.json());
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (!data) return <Skeleton className="h-64 w-full" />;
  if (!data.available) return <Card><p className="text-sm text-text-muted">Campaigns need the database.</p></Card>;
  const operator = role === 'operator';

  return (
    <div className="space-y-4">
      <Card className="grid gap-3 text-sm sm:grid-cols-[1fr_auto] sm:items-center">
        <p className="text-text-muted">
          Campaigns reach only wallets with a <span className="text-white">confirmed email</span> that <span className="text-white">opted in to product email</span> ({data.optedIn.toLocaleString()} today), never restricted wallets, and at most one marketing email per wallet every {data.frequencyCapDays} days. Every email has a one-click unsubscribe. Automated campaigns run daily at 14:00 UTC.
          {!data.emailEnabled && <span className="text-amber-300"> Email is not configured on this server, so nothing can be sent.</span>}
        </p>
        <Button size="sm" disabled={!operator} onClick={() => setEditing('new')}><Plus aria-hidden="true" size={14} />New campaign</Button>
      </Card>

      <Section title={`Campaigns (${data.campaigns.length})`}>
        {data.campaigns.length === 0 ? <p className="px-4 py-8 text-center text-sm text-text-muted">No campaigns yet.</p> : (
          <div className="data-table-scroll">
            <table className="data-table w-full min-w-[760px] text-xs">
              <thead className="text-text-muted">
                <tr className="border-b border-border">{['Campaign', 'Type', 'Audience', 'Status', 'Sent', 'Last run'].map((h, i) => <th key={h} scope="col" className={clsx('px-4 py-2 font-medium', i === 2 || i === 4 ? 'text-right' : 'text-left')}>{h}</th>)}</tr>
              </thead>
              <tbody>
                {data.campaigns.map((c) => (
                  <tr key={c.id} className="cursor-pointer border-b border-border/60 last:border-0 hover:bg-white/[0.03]" onClick={() => setEditing(c)}>
                    <td className="px-4 py-2.5"><span className="font-medium">{c.name}</span><span className="block truncate text-[11px] text-text-dim">{data.segments[c.segment] ?? c.segment}</span></td>
                    <td className="px-4 py-2.5 text-text-muted">{c.kind === 'automated' ? `Automated${c.repeatDays ? `, every ${c.repeatDays}d` : ', once each'}` : 'One-off'}</td>
                    <td className="px-4 py-2.5 text-right font-data tabular-nums">{c.audience.toLocaleString()}</td>
                    <td className="px-4 py-2.5">{c.kind === 'automated'
                      ? <span className={clsx('rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase', c.enabled ? 'bg-green/10 text-green' : 'bg-white/[0.06] text-text-muted')}>{c.enabled ? 'On' : 'Off'}</span>
                      : <span className="text-text-dim">{c.sentTotal ? 'Sent' : 'Draft'}</span>}</td>
                    <td className="px-4 py-2.5 text-right font-data tabular-nums">{c.sentTotal.toLocaleString()}{c.failedTotal > 0 && <span className="text-red"> · {c.failedTotal} failed</span>}</td>
                    <td className="px-4 py-2.5 text-text-muted">{timeAgo(c.lastRunAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="border-t border-border px-4 py-2 text-[11px] text-text-dim">Opens and clicks are in the Resend dashboard (emails are tagged campaign-ID). Links carry utm_campaign=cID.</p>
      </Section>

      {editing && <CampaignEditor campaign={editing === 'new' ? null : editing} segments={data.segments} operator={operator} onClose={() => setEditing(null)} onChanged={() => void load()} />}
    </div>
  );
}

function CampaignEditor({ campaign, segments, operator, onClose, onChanged }: { campaign: Campaign | null; segments: Record<string, string>; operator: boolean; onClose: () => void; onChanged: () => void }) {
  const [f, setF] = useState(campaign ?? { ...blank(), id: 0 } as unknown as Campaign);
  const [items, setItems] = useState((campaign?.content.items ?? []).map((i) => `${i.title}: ${i.body}`).join('\n'));
  const [busy, setBusy] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ audience: number; sample: string[] } | null>(null);
  const [confirmSend, setConfirmSend] = useState(false);
  const isNew = !campaign;
  const set = (patch: Partial<Campaign>) => setF((x) => ({ ...x, ...patch }));
  const setContent = (patch: Partial<Content>) => setF((x) => ({ ...x, content: { ...x.content, ...patch } }));

  const payload = () => ({
    name: f.name, kind: f.kind, segment: f.segment, repeatDays: f.kind === 'automated' ? f.repeatDays : null,
    content: { ...f.content, items: items.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const [t, ...rest] = l.split(':'); return { title: t.trim(), body: rest.join(':').trim() || t.trim() }; }) },
  });

  const run = async (label: string, fn: () => Promise<void>) => { setBusy(label); try { await fn(); } finally { setBusy(null); } };
  const save = () => run('save', async () => {
    const r = isNew ? await act('/api/admin/campaigns', payload()) : await act(`/api/admin/campaigns/${f.id}`, { action: 'save', ...payload() });
    if (r.ok) { pushToast('Campaign saved', 'success'); onChanged(); if (isNew) onClose(); }
  });

  return (
    <Dialog open onClose={onClose} title={isNew ? 'New campaign' : f.name} size="xl">
      <div className="space-y-4 text-sm">
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label="Name (internal)" value={f.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} placeholder="October product update" />
          <label className="block text-xs text-text-muted">Type
            <select value={f.kind} onChange={(e) => set({ kind: e.target.value as Campaign['kind'] })} disabled={!isNew} className="mt-1 h-9 w-full rounded-[var(--radius-control)] border border-white/[0.09] bg-black px-2 text-sm text-white focus-ring">
              <option value="broadcast">One-off: send when I press Send</option>
              <option value="automated">Automated: daily, to new members of the segment</option>
            </select>
          </label>
          <label className="block text-xs text-text-muted">Who receives it
            <select value={f.segment} onChange={(e) => set({ segment: e.target.value })} className="mt-1 h-9 w-full rounded-[var(--radius-control)] border border-white/[0.09] bg-black px-2 text-sm text-white focus-ring">
              {Object.entries(segments).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          {f.kind === 'automated' && (
            <Input label="Send again every N days (empty = once per wallet)" inputMode="numeric" value={f.repeatDays ?? ''} onChange={(e) => set({ repeatDays: e.target.value ? Number(e.target.value) : null })} placeholder="e.g. 30" />
          )}
        </div>

        <div className="space-y-3 rounded-lg border border-border p-3">
          <p className="flex items-center gap-1.5 text-xs font-semibold"><Mail aria-hidden="true" size={13} />Email</p>
          <Input label="Subject and headline" value={f.content.title} maxLength={120} onChange={(e) => setContent({ title: e.target.value })} />
          <Input label="Intro" value={f.content.intro} maxLength={400} onChange={(e) => setContent({ intro: e.target.value })} />
          <label className="block text-xs text-text-muted">Points, one per line as &ldquo;Title: text&rdquo; (up to 6)
            <textarea value={items} onChange={(e) => setItems(e.target.value)} rows={4} className="mt-1 w-full rounded-[var(--radius-control)] border border-white/[0.09] bg-white/[0.03] px-3 py-2 text-sm text-white focus:border-brand/50 focus:outline-none" />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <Input label="Button label" value={f.content.ctaLabel} maxLength={40} onChange={(e) => setContent({ ctaLabel: e.target.value })} />
            <Input label="Button link (perpsxdex.xyz only)" value={f.content.ctaUrl} onChange={(e) => setContent({ ctaUrl: e.target.value })} />
          </div>
          <p className="text-[11px] text-text-dim">Say only what is true today. No promises of profit, and mention risk where trading is encouraged.</p>
        </div>

        {preview && <p className="flex items-center gap-1.5 text-xs text-text-muted"><UsersIcon aria-hidden="true" size={13} />{preview.audience.toLocaleString()} wallets in this segment right now{preview.sample.length ? `, e.g. ${preview.sample.join(', ')}` : ''}. Wallets emailed in the last few days are skipped.</p>}

        {confirmSend && (
          <div className="space-y-2 rounded-lg border border-amber-400/40 p-3 text-xs text-amber-200">
            <p>{f.kind === 'broadcast' ? 'Send this campaign now' : 'Run this automation now'} to up to {preview?.audience ?? '…'} wallets? Each wallet receives it once{f.kind === 'automated' && f.repeatDays ? ` per ${f.repeatDays} days` : ''}. This cannot be undone.</p>
            <div className="flex gap-2">
              <Button size="sm" variant="danger" loading={busy === 'send'} onClick={() => void run('send', async () => {
                const r = await act(`/api/admin/campaigns/${f.id}`, { action: 'send' });
                if (r.ok) { pushToast(`Sent ${r.data.sent} · skipped ${r.data.skipped}${r.data.failed ? ` · ${r.data.failed} failed` : ''}`, 'success'); setConfirmSend(false); onChanged(); }
              })}><Send aria-hidden="true" size={13} />Confirm send</Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirmSend(false)}>Cancel</Button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-2 border-t border-border pt-3">
          <Button size="sm" loading={busy === 'save'} disabled={!operator} onClick={() => void save()}>{isNew ? 'Create (stays off)' : 'Save changes'}</Button>
          {!isNew && <>
            <Button size="sm" variant="secondary" loading={busy === 'preview'} onClick={() => void run('preview', async () => { const r = await act(`/api/admin/campaigns/${f.id}`, { action: 'preview' }); if (r.ok) setPreview(r.data as { audience: number; sample: string[] }); })}>Preview audience</Button>
            <Button size="sm" variant="secondary" loading={busy === 'test'} disabled={!operator} onClick={() => void run('test', async () => { const r = await act(`/api/admin/campaigns/${f.id}`, { action: 'test' }); if (r.ok) pushToast(`Test sent to ${r.data.to}`, 'success'); })}>Send test to me</Button>
            {f.kind === 'automated' && (
              <Button size="sm" variant={f.enabled ? 'secondary' : 'danger'} loading={busy === 'toggle'} disabled={!operator} onClick={() => void run('toggle', async () => {
                const r = await act(`/api/admin/campaigns/${f.id}`, { action: f.enabled ? 'disable' : 'enable' });
                if (r.ok) { set({ enabled: !f.enabled }); onChanged(); pushToast(f.enabled ? 'Automation off' : 'Automation on: runs daily at 14:00 UTC', 'success'); }
              })}>{f.enabled ? 'Turn off' : 'Turn on'}</Button>
            )}
            <Button size="sm" variant="danger" disabled={!operator} onClick={() => void run('preview', async () => { const r = await act(`/api/admin/campaigns/${f.id}`, { action: 'preview' }); if (r.ok) { setPreview(r.data as { audience: number; sample: string[] }); setConfirmSend(true); } })}>
              <Send aria-hidden="true" size={13} />{f.kind === 'broadcast' ? 'Send now' : 'Run now'}
            </Button>
          </>}
        </div>
        {!isNew && <p className="text-[11px] text-text-dim">Save changes before sending a test or the campaign. Sent {f.sentTotal.toLocaleString()} so far{f.failedTotal ? `, ${f.failedTotal} failed` : ''}.</p>}
      </div>
    </Dialog>
  );
}
