'use client';

import { useCallback, useEffect, useState } from 'react';
import clsx from 'clsx';
import { Button } from '@/components/ui';
import { INCIDENT_IMPACTS, INCIDENT_STATUSES, STATUS_COMPONENTS, type IncidentImpact, type IncidentStatus } from '@/lib/status';
import { Section, shortAddr } from './shared';

interface Update { status: IncidentStatus; body: string; at: number; author?: string }
interface Incident {
  id: number; title: string; impact: IncidentImpact; components: string[]; status: IncidentStatus;
  createdAt: number; resolvedAt: number | null; createdBy?: string; updates: Update[];
}

const ERRORS: Record<string, string> = {
  invalid_title: 'Write a title of 3 to 140 characters.',
  invalid_body: 'Write an update of up to 2,000 characters.',
  invalid_components: 'Choose at least one affected component.',
  invalid_impact: 'Choose an impact.',
  invalid_status: 'Choose a status.',
  forbidden: 'Only operators can post to the status page.',
  not_found: 'That incident no longer exists.',
};
const label = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const when = (t: number) => new Date(t).toLocaleString();

async function post(url: string, body: Record<string, unknown>): Promise<string | null> {
  const res = await fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
  if (!res) return 'Network error. Try again.';
  if (res.ok) return null;
  const j = await res.json().catch(() => ({}));
  return ERRORS[j.error] ?? `Failed (${j.error ?? res.status}).`;
}

const field = 'w-full rounded-[var(--radius-control)] border border-border bg-surface-2 px-3 py-2 text-sm text-white placeholder:text-text-dim focus-ring';

function UpdateForm({ incident, onDone }: { incident: Incident; onDone: () => void }) {
  const [status, setStatus] = useState<IncidentStatus>(incident.status === 'investigating' ? 'identified' : incident.status === 'identified' ? 'monitoring' : 'resolved');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form className="mt-3 space-y-2" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setError(null);
      const err = await post(`/api/admin/incidents/${incident.id}`, { status, body });
      setBusy(false);
      if (err) setError(err); else { setBody(''); onDone(); }
    }}>
      <div className="flex flex-wrap gap-2">
        <label className="sr-only" htmlFor={`st-${incident.id}`}>New status</label>
        <select id={`st-${incident.id}`} value={status} onChange={(e) => setStatus(e.target.value as IncidentStatus)} className={clsx(field, 'w-auto')}>
          {INCIDENT_STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
        </select>
        <label className="sr-only" htmlFor={`bd-${incident.id}`}>Update</label>
        <input id={`bd-${incident.id}`} value={body} onChange={(e) => setBody(e.target.value)} placeholder="What changed? Visible on the public status page." className={clsx(field, 'flex-1 min-w-[200px]')} />
        <Button type="submit" size="sm" loading={busy} disabled={busy || !body.trim()}>Post update</Button>
      </div>
      {error && <p role="alert" className="text-xs text-red">{error}</p>}
    </form>
  );
}

function NewIncident({ onDone }: { onDone: () => void }) {
  const [title, setTitle] = useState('');
  const [impact, setImpact] = useState<IncidentImpact>('minor');
  const [status, setStatus] = useState<IncidentStatus>('investigating');
  const [components, setComponents] = useState<string[]>(['perps']);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form className="space-y-3 p-4" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setError(null);
      const err = await post('/api/admin/incidents', { title, impact, status, components, body });
      setBusy(false);
      if (err) setError(err); else { setTitle(''); setBody(''); onDone(); }
    }}>
      <div>
        <label htmlFor="inc-title" className="mb-1 block text-xs text-text-muted">Title</label>
        <input id="inc-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Orders failing to submit" className={field} />
      </div>
      <div className="flex flex-wrap gap-4">
        <div>
          <label htmlFor="inc-impact" className="mb-1 block text-xs text-text-muted">Impact</label>
          <select id="inc-impact" value={impact} onChange={(e) => setImpact(e.target.value as IncidentImpact)} className={clsx(field, 'w-auto')}>
            {INCIDENT_IMPACTS.map((s) => <option key={s} value={s}>{label(s)}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="inc-status" className="mb-1 block text-xs text-text-muted">Status</label>
          <select id="inc-status" value={status} onChange={(e) => setStatus(e.target.value as IncidentStatus)} className={clsx(field, 'w-auto')}>
            {INCIDENT_STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
          </select>
        </div>
      </div>
      <fieldset>
        <legend className="mb-1 text-xs text-text-muted">Affected components</legend>
        <div className="flex flex-wrap gap-3">
          {STATUS_COMPONENTS.map((c) => (
            <label key={c.key} className="flex items-center gap-2 text-sm text-white/85">
              <input type="checkbox" className="h-4 w-4 accent-white" checked={components.includes(c.key)}
                onChange={(e) => setComponents((cur) => e.target.checked ? [...cur, c.key] : cur.filter((k) => k !== c.key))} />
              {c.name}
            </label>
          ))}
        </div>
      </fieldset>
      <div>
        <label htmlFor="inc-body" className="mb-1 block text-xs text-text-muted">First update (public)</label>
        <textarea id="inc-body" value={body} onChange={(e) => setBody(e.target.value)} rows={3} placeholder="What users see and what we are doing about it." className={field} />
      </div>
      {error && <p role="alert" className="text-xs text-red">{error}</p>}
      <Button type="submit" loading={busy} disabled={busy}>Publish incident</Button>
    </form>
  );
}

/** Team dashboard → Status: post and update incidents on the public /status page. */
export function StatusPanel({ role }: { role: 'operator' | 'viewer' }) {
  const [data, setData] = useState<{ available: boolean; incidents?: Incident[] } | null>(null);
  const load = useCallback(async () => {
    const res = await fetch('/api/admin/incidents', { credentials: 'same-origin', cache: 'no-store' }).catch(() => null);
    setData(res?.ok ? await res.json() : { available: false });
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (!data) return <p className="text-sm text-text-muted">Loading…</p>;
  if (!data.available) return <p className="text-sm text-text-muted">Incidents need the database (DATABASE_URL).</p>;
  const open = (data.incidents ?? []).filter((i) => i.status !== 'resolved');
  const closed = (data.incidents ?? []).filter((i) => i.status === 'resolved');

  const card = (i: Incident) => (
    <li key={i.id} className="px-4 py-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium text-white">{i.title}</span>
        <span className="text-xs text-text-muted">{label(i.impact)} · {label(i.status)} · {i.components.join(', ')}</span>
      </div>
      <ol className="mt-2 space-y-1 border-l border-border pl-3 text-xs text-text-muted">
        {i.updates.map((u, k) => <li key={k}><span className="text-white/85">{label(u.status)}:</span> {u.body} <span className="text-text-dim">· {when(u.at)}{u.author ? ` · ${shortAddr(u.author)}` : ''}</span></li>)}
      </ol>
      {role === 'operator' && i.status !== 'resolved' && <UpdateForm incident={i} onDone={() => void load()} />}
    </li>
  );

  return (
    <div className="space-y-5">
      <p className="text-xs text-text-muted">Everything here is public on <a href="/status" target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-white">/status</a>. Checks are recorded hourly; the public page runs a live check when the latest record is stale. Post an incident when users are affected or for planned maintenance. Pause switches also show there.</p>
      {role === 'operator' && <Section title="New incident"><NewIncident onDone={() => void load()} /></Section>}
      <Section title={`Open incidents (${open.length})`}>
        {open.length ? <ul className="divide-y divide-border">{open.map(card)}</ul> : <p className="px-4 py-3 text-sm text-text-muted">None. The status page shows all systems from the automated checks.</p>}
      </Section>
      <Section title="Resolved (last 90 days)">
        {closed.length ? <ul className="divide-y divide-border">{closed.map(card)}</ul> : <p className="px-4 py-3 text-sm text-text-muted">No resolved incidents.</p>}
      </Section>
    </div>
  );
}
