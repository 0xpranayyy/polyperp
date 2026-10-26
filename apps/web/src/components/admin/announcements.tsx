'use client';

import { useCallback, useEffect, useState } from 'react';
import clsx from 'clsx';
import { Button, Input } from '@/components/ui';
import { Section, shortAddr } from './shared';

type Tone = 'info' | 'promo' | 'maintenance' | 'warning';
type State = 'draft' | 'scheduled' | 'published' | 'disabled';
interface Audit { action: string; actor: string; at: string }
interface Announcement {
  id: number; message: string; tone: Tone; ctaLabel: string | null; ctaUrl: string | null;
  startsAt: string; endsAt: string | null; state: State; effectiveState: 'draft' | 'scheduled' | 'active' | 'expired' | 'disabled';
  createdBy: string; createdAt: string; updatedBy: string; updatedAt: string; audit: Audit[];
}
interface Fields { message: string; tone: Tone; ctaLabel: string; ctaUrl: string; startsAt: string; endsAt: string }

const field = 'w-full rounded-[var(--radius-control)] border border-border bg-surface-2 px-3 py-2 text-sm text-white placeholder:text-text-dim focus-ring';
const toUtcField = (value: string | null) => value ? new Date(value).toISOString().slice(0, 16) : '';
const initialFields = (): Fields => ({ message: '', tone: 'info', ctaLabel: '', ctaUrl: '', startsAt: toUtcField(new Date().toISOString()), endsAt: '' });
const toneName: Record<Tone, string> = { info: 'Information', promo: 'Offer', maintenance: 'Maintenance', warning: 'Warning' };
const statusName = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const errors: Record<string, string> = {
  invalid_message: 'Message must contain 1–500 characters.', invalid_tone: 'Choose a valid announcement style.',
  invalid_cta_label: 'CTA text must be 1–40 characters.', invalid_cta_url: 'Use a site path or an HTTPS link.',
  incomplete_cta: 'Enter both the CTA text and its destination, or leave both empty.', invalid_starts_at: 'Enter a valid UTC start time.',
  invalid_ends_at: 'Enter a valid UTC end time.', invalid_window: 'End time must be after the start time.',
  schedule_conflict: 'Another announcement is scheduled during this time. Adjust its window before publishing.',
  already_expired: 'This announcement end time is in the past.', not_found: 'That announcement no longer exists.',
  forbidden: 'Only operators can manage announcements.',
};

async function request(url: string, body?: Record<string, unknown>) {
  const response = await fetch(url, { method: body ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store',
    ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}) }).catch(() => null);
  if (!response) throw new Error('Network error. Try again.');
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(errors[result.error] ?? `Request failed (${response.status}).`);
  return result;
}

export function AnnouncementsPanel({ role }: { role: 'operator' | 'viewer' }) {
  const [items, setItems] = useState<Announcement[] | null>(null);
  const [fields, setFields] = useState<Fields>(initialFields);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const load = useCallback(async () => {
    try { const result = await request('/api/admin/announcements'); setItems(result.announcements as Announcement[]); setError(null); }
    catch (e) { setItems(null); setError(e instanceof Error ? e.message : 'Could not load announcements.'); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const submit = async (action: 'save' | 'publish', id = editingId) => {
    setBusy(true); setError(null); setNotice(null);
    try {
      const startsAt = fields.startsAt ? new Date(`${fields.startsAt}:00Z`).toISOString() : '';
      const endsAt = fields.endsAt ? new Date(`${fields.endsAt}:00Z`).toISOString() : null;
      await request('/api/admin/announcements', { action, ...(id ? { id } : {}), message: fields.message, tone: fields.tone,
        ctaLabel: fields.ctaLabel, ctaUrl: fields.ctaUrl, startsAt, endsAt });
      setNotice(action === 'save' ? 'Draft saved.' : fields.startsAt && new Date(`${fields.startsAt}:00Z`) > new Date() ? 'Announcement scheduled.' : 'Announcement published sitewide.');
      setFields(initialFields()); setEditingId(null); await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save announcement.'); }
    finally { setBusy(false); }
  };

  const edit = (item: Announcement) => {
    setEditingId(item.id); setError(null); setNotice(null);
    setFields({ message: item.message, tone: item.tone, ctaLabel: item.ctaLabel ?? '', ctaUrl: item.ctaUrl ?? '', startsAt: toUtcField(item.startsAt), endsAt: toUtcField(item.endsAt) });
  };

  const unpublish = async (id: number) => {
    setBusy(true); setError(null); setNotice(null);
    try { await request('/api/admin/announcements', { action: 'unpublish', id }); setNotice('Announcement unpublished. Its history was retained.'); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not unpublish announcement.'); }
    finally { setBusy(false); }
  };

  const startsInFuture = !!fields.startsAt && new Date(`${fields.startsAt}:00Z`).getTime() > Date.now();
  const editingItem = items?.find((item) => item.id === editingId);
  const previewTone = fields.tone === 'maintenance' || fields.tone === 'warning'
    ? 'border-amber-300/30 bg-[#1a1405] text-amber-100' : 'border-blue-200/30 bg-[#e8edff] text-blue-950';

  return <div className="space-y-5">
    <p className="text-xs leading-5 text-text-muted">Publish one sitewide message at a time. Scheduling conflicts are rejected. Times are entered and stored in UTC. Emergency pause and status-page controls remain separate.</p>
    {role !== 'operator' ? <p className="text-sm text-text-muted">Operator access is required to manage announcements.</p> : <>
      <Section title={editingId ? `Edit announcement #${editingId}` : 'Create announcement'}>
        <form className="space-y-3 p-4" onSubmit={(event) => { event.preventDefault(); void submit('publish'); }}>
          <div>
            <label htmlFor="announcement-message" className="mb-1 block text-xs text-text-muted">Message</label>
            <textarea id="announcement-message" value={fields.message} maxLength={500} rows={2} required placeholder="Write a clear, concise update for PerpsX users."
              onChange={(event) => setFields({ ...fields, message: event.target.value })} className={clsx(field, 'resize-y')} />
            <p className="mt-1 text-right text-[11px] text-text-dim">{fields.message.length}/500</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div><label htmlFor="announcement-tone" className="mb-1 block text-xs text-text-muted">Style</label>
              <select id="announcement-tone" value={fields.tone} onChange={(event) => setFields({ ...fields, tone: event.target.value as Tone })} className={field}>
                {(Object.keys(toneName) as Tone[]).map((tone) => <option key={tone} value={tone}>{toneName[tone]}</option>)}
              </select>
            </div>
            <Input label="Start (UTC)" type="datetime-local" value={fields.startsAt} onChange={(event) => setFields({ ...fields, startsAt: event.target.value })} />
            <Input label="End (UTC, optional)" type="datetime-local" value={fields.endsAt} onChange={(event) => setFields({ ...fields, endsAt: event.target.value })} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Input label="Button text (optional)" maxLength={40} value={fields.ctaLabel} placeholder="Learn more" onChange={(event) => setFields({ ...fields, ctaLabel: event.target.value })} />
            <Input label="Button link (optional)" maxLength={2048} value={fields.ctaUrl} placeholder="/status or https://example.com" onChange={(event) => setFields({ ...fields, ctaUrl: event.target.value })} />
          </div>
          <div className={clsx('flex flex-wrap items-center gap-3 rounded-lg border px-3 py-2.5 text-xs', previewTone)}>
            <span className="min-w-0 flex-1">{fields.message || 'Announcement preview appears here.'}</span>
            {fields.ctaLabel && <span className="shrink-0 font-semibold underline">{fields.ctaLabel}</span>}
          </div>
          {error && <p role="alert" className="text-xs text-red">{error}</p>}
          {notice && <p role="status" className="text-xs text-green">{notice}</p>}
          {editingItem?.effectiveState === 'active' && <p className="text-xs text-amber-200">This announcement is live. Saving changes here updates it immediately.</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" size="sm" loading={busy} disabled={busy} onClick={() => void submit('save')}>{editingId ? 'Save changes' : 'Save draft'}</Button>
            <Button type="submit" size="sm" loading={busy} disabled={busy || !fields.message.trim() || !fields.startsAt}>{editingItem?.effectiveState === 'active' && !startsInFuture ? 'Update sitewide' : startsInFuture ? 'Schedule sitewide' : 'Publish sitewide'}</Button>
            {editingId && <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => { setEditingId(null); setFields(initialFields()); setError(null); }}>Cancel edit</Button>}
          </div>
        </form>
      </Section>
      <Section title={`Announcement history (${items?.length ?? '…'})`}>
        {items === null ? <div className="flex items-center gap-3 p-4 text-sm text-text-muted"><span>{error ? 'Announcement history is unavailable.' : 'Loading…'}</span>{error && <Button size="sm" variant="secondary" onClick={() => void load()}>Retry</Button>}</div> : items.length === 0 ? <p className="p-4 text-sm text-text-muted">No announcements yet.</p> :
          <ul className="divide-y divide-border">{items.map((item) => <li key={item.id} className="space-y-2 px-4 py-3">
            <div className="flex flex-wrap items-center gap-2 text-sm"><span className="font-medium text-white">{item.message}</span><span className="rounded-full border border-border px-2 py-0.5 text-[11px] text-text-muted">{statusName(item.effectiveState)} · {toneName[item.tone]}</span></div>
            <p className="text-[11px] text-text-dim">UTC {new Date(item.startsAt).toISOString().replace('T', ' ').slice(0, 16)}{item.endsAt ? ` → ${new Date(item.endsAt).toISOString().replace('T', ' ').slice(0, 16)}` : ' · no end time'} · created by {shortAddr(item.createdBy)}</p>
            {item.audit.length > 0 && <p className="text-[11px] text-text-dim">History: {item.audit.map((entry) => `${entry.action} by ${shortAddr(entry.actor)} · ${new Date(entry.at).toISOString().replace('T', ' ').slice(0, 16)} UTC`).join(' · ')}</p>}
            <div className="flex gap-2"><Button size="sm" variant="secondary" disabled={busy} onClick={() => edit(item)}>Edit</Button>
              {(item.state === 'scheduled' || item.state === 'published') && <Button size="sm" variant="secondary" disabled={busy} onClick={() => void unpublish(item.id)}>Unpublish</Button>}</div>
          </li>)}</ul>}
      </Section>
    </>}
  </div>;
}
