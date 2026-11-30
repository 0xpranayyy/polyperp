import type { Metadata } from 'next';
import clsx from 'clsx';
import { pageMetadata } from '@/lib/seo';
import { loadPublicStatus, type Incident } from '@/lib/server/status';
import { HISTORY_DAYS, OVERALL_COPY, STATE_COPY, formatUptime, type ComponentState, type IncidentStatus, type OverallState } from '@/lib/status';

export const metadata: Metadata = pageMetadata({
  title: 'Status',
  description: 'Live status of PerpsX and the services it depends on: trading on Polymarket Perps, wallet setup, the Polygon network and PerpsX accounts. 90-day uptime and incident history.',
  path: '/status',
});
// Dynamic: the pause switches are read uncached (Edge Config, no-store).
export const dynamic = 'force-dynamic';

const OVERALL_TONE: Record<OverallState, string> = {
  operational: 'bg-green', degraded: 'bg-amber-300', maintenance: 'bg-sky-400',
  partial_outage: 'bg-orange-400', major_outage: 'bg-red', unknown: 'bg-white/30',
};
const STATE_TONE: Record<ComponentState, string> = {
  operational: 'text-green', degraded: 'text-amber-300', paused: 'text-orange-300',
  maintenance: 'text-sky-300', outage: 'text-red', unknown: 'text-text-dim',
};
const STATUS_LABEL: Record<IncidentStatus, string> = {
  investigating: 'Investigating', identified: 'Identified', monitoring: 'Monitoring', resolved: 'Resolved', scheduled: 'Scheduled',
};
const IMPACT_LABEL = { minor: 'Minor', major: 'Major', maintenance: 'Maintenance' } as const;
const IMPACT_TONE = { minor: 'border-amber-300/40 text-amber-300', major: 'border-red/50 text-red', maintenance: 'border-sky-400/40 text-sky-300' } as const;

// Formatters are built once: creating one per call (about 360 per render, one per
// uptime bar) was most of this page's render time.
const TIME_FMT = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const DAY_FMT = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
const fmt = (t: number) => `${TIME_FMT.format(t)} UTC`;
const fmtDay = (d: string) => DAY_FMT.format(new Date(`${d}T00:00:00Z`));

function ago(t: number, now: number): string {
  const m = Math.max(0, Math.round((now - t) / 60_000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
}

function barTone(pct: number | null) {
  if (pct == null) return 'bg-white/[0.07]';
  if (pct >= 99.5) return 'bg-green/80';
  if (pct >= 95) return 'bg-amber-300/85';
  return 'bg-red/85';
}

function IncidentCard({ incident }: { incident: Incident }) {
  return (
    <article className="rounded-[var(--radius-panel)] border border-border bg-surface p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-base font-semibold text-white">{incident.title}</h3>
        <span className={clsx('rounded-full border px-2 py-0.5 text-[11px] font-medium', IMPACT_TONE[incident.impact])}>{IMPACT_LABEL[incident.impact]}</span>
        <span className="rounded-full border border-border px-2 py-0.5 text-[11px] text-text-muted">{STATUS_LABEL[incident.status]}</span>
      </div>
      <ol className="mt-4 space-y-3 border-l border-border pl-4">
        {incident.updates.map((u, i) => (
          <li key={i}>
            <p className="text-sm text-white/90"><span className="font-medium text-white">{STATUS_LABEL[u.status]}.</span> {u.body}</p>
            <p className="mt-1 text-xs text-text-dim"><time dateTime={new Date(u.at).toISOString()}>{fmt(u.at)}</time></p>
          </li>
        ))}
      </ol>
    </article>
  );
}

export default async function StatusPage() {
  const status = await loadPublicStatus();
  const now = Date.now();
  const active = status.incidents.filter((i) => i.status !== 'resolved');
  const past = status.incidents.filter((i) => i.status === 'resolved');
  const monitor = process.env.NEXT_PUBLIC_STATUS_MONITOR_URL?.trim();

  return (
    <div className="mx-auto max-w-[880px] px-4 py-10 sm:py-14">
      <h1 className="text-3xl font-semibold tracking-[-0.03em] text-white">PerpsX status</h1>
      <p className="mt-2 text-sm text-text-muted">Live health of PerpsX and the services it runs on. Funds always stay on Polymarket and remain reachable at polymarket.com.</p>

      <section aria-label="Current status" className="mt-8 flex items-center gap-4 rounded-[var(--radius-panel)] border border-border bg-surface px-5 py-5">
        <span className={clsx('relative flex h-3 w-3 shrink-0 rounded-full', OVERALL_TONE[status.overall])}>
          {status.overall === 'operational' && <span className="absolute inset-0 animate-ping rounded-full bg-green opacity-40" />}
        </span>
        <div className="min-w-0">
          <p className="text-lg font-semibold text-white" aria-live="polite">{OVERALL_COPY[status.overall]}</p>
          <p className="text-xs text-text-dim">
            {status.checkedAt ? `Checked ${ago(status.checkedAt, now)}` : 'No checks yet'}
            {status.source === 'live' && ' · live check'}
          </p>
        </div>
      </section>

      {active.length > 0 && (
        <section aria-labelledby="active-incidents" className="mt-8">
          <h2 id="active-incidents" className="mb-3 text-sm font-semibold text-white">Active incidents</h2>
          <div className="space-y-3">{active.map((i) => <IncidentCard key={i.id} incident={i} />)}</div>
        </section>
      )}

      <section aria-labelledby="components" className="mt-8">
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <h2 id="components" className="text-sm font-semibold text-white">Components</h2>
          <p className="text-xs text-text-dim"><span className="hidden sm:inline">{HISTORY_DAYS}</span><span className="sm:hidden">30</span>-day uptime</p>
        </div>
        <ul className="divide-y divide-border overflow-hidden rounded-[var(--radius-panel)] border border-border bg-surface">
          {status.components.map((c) => (
            <li key={c.key} className="px-5 py-4">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-white">{c.name}</p>
                  <p className="text-xs text-text-dim">{c.description}</p>
                </div>
                <p className={clsx('shrink-0 text-xs font-medium', STATE_TONE[c.state])}>
                  {STATE_COPY[c.state]}
                  {c.since && c.state !== 'operational' && c.state !== 'unknown' && <span className="block text-right font-normal text-text-dim">since {fmt(c.since)}</span>}
                </p>
              </div>
              <div className="mt-3 flex h-7 items-stretch gap-[2px]" role="img"
                aria-label={`${c.name}: ${formatUptime(c.uptime90)} uptime over ${HISTORY_DAYS} days`}>
                {c.days.map((d, i) => (
                  <span key={d.day} aria-hidden="true"
                    title={`${fmtDay(d.day)} · ${d.pct == null ? 'no data' : `${formatUptime(d.pct)} up${d.down ? ` · ${d.down} failed check${d.down > 1 ? 's' : ''}` : ''}`}`}
                    className={clsx('flex-1 rounded-[2px]', barTone(d.pct), i < c.days.length - 30 && 'hidden sm:block')} />
                ))}
              </div>
              <div className="mt-1.5 flex justify-between text-[11px] text-text-dim">
                <span><span className="hidden sm:inline">{HISTORY_DAYS}</span><span className="sm:hidden">30</span> days ago</span>
                <span>{c.uptime90 == null ? 'No history yet' : `${formatUptime(c.uptime90)} uptime`}</span>
                <span>Today</span>
              </div>
            </li>
          ))}
        </ul>
        {!status.historyAvailable && (
          <p className="mt-2 text-xs text-text-dim">Uptime history fills in as the 5-minute checks run.</p>
        )}
      </section>

      <section aria-labelledby="past-incidents" className="mt-10">
        <h2 id="past-incidents" className="mb-3 text-sm font-semibold text-white">Past incidents</h2>
        {past.length > 0
          ? <div className="space-y-3">{past.map((i) => <IncidentCard key={i.id} incident={i} />)}</div>
          : <p className="text-sm text-text-muted">No incidents in the last 30 days.</p>}
      </section>

      <footer className="mt-10 border-t border-border pt-5 text-xs leading-relaxed text-text-dim">
        <p>Checks are recorded hourly; when the latest record is older than 15 minutes, this page runs a live check that is not added to uptime history. A component is slow when it takes over 1.5 seconds to answer, and down when it fails twice in a row. Times are UTC.</p>
        {monitor && <p className="mt-2">Independent uptime monitor: <a href={monitor} className="text-text-muted underline underline-offset-2 hover:text-white">{monitor.replace(/^https?:\/\//, '')}</a></p>}
      </footer>
    </div>
  );
}
