'use client';

import { useCallback, useEffect, useState } from 'react';
import clsx from 'clsx';
import { AlertTriangle, CheckCircle2, HelpCircle, RefreshCw, XCircle } from 'lucide-react';
import { Button, Skeleton } from '@/components/ui';
import { Section, timeAgo } from './shared';

interface JobStatus { ok: boolean; at: string; error?: string; manifestKey?: string; ageHours?: number; rows?: Record<string, number>; ms?: number }
interface DataHealth {
  backups: { configured: boolean; backup: JobStatus | null; drill: JobStatus | null; error: string | null };
  integrity: { ok: boolean; schemaVersion: number; latestVersion: number; accounts: number; ledgerRows: number; ledgerPoints: number; erasures: number; issues: { check: string; count: number }[] } | null;
  database: { sizeBytes: number; tables: { name: string; rows: number }[] } | null;
}

const bytes = (b: number) => (b < 1024 ** 2 ? `${(b / 1024).toFixed(0)} KB` : b < 1024 ** 3 ? `${(b / 1024 ** 2).toFixed(1)} MB` : `${(b / 1024 ** 3).toFixed(2)} GB`);

/** Healthy only when the job passed and ran recently enough (a day plus slack). */
function jobState(j: JobStatus | null): 'ok' | 'stale' | 'failed' | 'unknown' {
  if (!j) return 'unknown';
  if (!j.ok) return 'failed';
  return Date.now() - Date.parse(j.at) > 30 * 3_600_000 ? 'stale' : 'ok';
}

function StateBadge({ state }: { state: ReturnType<typeof jobState> }) {
  const map = {
    ok: { Icon: CheckCircle2, text: 'Healthy', cls: 'bg-green/10 text-green' },
    stale: { Icon: AlertTriangle, text: 'Overdue', cls: 'bg-amber-300/10 text-amber-300' },
    failed: { Icon: XCircle, text: 'Failed', cls: 'bg-red/15 text-red' },
    unknown: { Icon: HelpCircle, text: 'No data', cls: 'bg-white/[0.06] text-text-muted' },
  }[state];
  return <span className={clsx('inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold', map.cls)}><map.Icon aria-hidden="true" size={12} />{map.text}</span>;
}

export function DataPanel() {
  const [d, setD] = useState<DataHealth | null>(null);
  const load = useCallback(async () => {
    setD(null);
    const res = await fetch('/api/admin/data', { cache: 'no-store', credentials: 'same-origin' }).catch(() => null);
    if (res?.ok) setD(await res.json());
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (!d) return <Skeleton className="h-64 w-full" />;
  const b = d.backups;
  return (
    <div className="space-y-4">
      <Section title="Backups" actions={<Button size="sm" variant="ghost" onClick={() => void load()}><RefreshCw aria-hidden="true" size={13} />Refresh</Button>}>
        {!b.configured ? (
          <p className="px-4 py-4 text-sm text-text-muted">Backup status needs BACKUP_STATUS_URL and BACKUP_STATUS_TOKEN on this project. Backups themselves run in the perpsx-backup project.</p>
        ) : b.error ? (
          <p className="px-4 py-4 text-sm text-red">Could not read backup status: {b.error}</p>
        ) : (
          <div className="grid divide-y divide-border md:grid-cols-2 md:divide-x md:divide-y-0">
            {([['Daily backup to R2', b.backup, '02:30 UTC'], ['Restore drill', b.drill, '04:00 UTC']] as const).map(([label, j, when]) => (
              <div key={label} className="space-y-1.5 px-4 py-3.5">
                <div className="flex items-center justify-between gap-2"><span className="text-sm font-medium">{label}</span><StateBadge state={jobState(j)} /></div>
                <p className="text-xs text-text-muted">{j ? <>Last run {timeAgo(j.at)} · {new Date(j.at).toLocaleString()}{j.ms != null && ` · ${(j.ms / 1000).toFixed(1)} s`}</> : 'Has not run yet.'} Runs daily at {when}.</p>
                {j?.error && <p className="text-xs text-red">{j.error}</p>}
                {j?.manifestKey && <p className="truncate font-data text-[11px] text-text-dim">{j.manifestKey}</p>}
                {j?.rows && <p className="text-[11px] text-text-dim">{Object.values(j.rows).reduce((s, n) => s + n, 0).toLocaleString()} rows across {Object.keys(j.rows).length} tables</p>}
              </div>
            ))}
          </div>
        )}
        <p className="border-t border-border px-4 py-2 text-[11px] text-text-dim">Also covered by Neon point-in-time restore (7 days). Backups are locked against deletion for 90 days. A failed job emails the alert address.</p>
      </Section>

      <Section title="Rewards integrity (live)">
        {!d.integrity ? <p className="px-4 py-4 text-sm text-text-muted">Needs the database.</p> : (
          <div className="px-4 py-3.5 text-sm">
            <div className="flex flex-wrap items-center gap-3">
              <StateBadge state={d.integrity.ok ? 'ok' : 'failed'} />
              <span className="text-xs text-text-muted">Schema {d.integrity.schemaVersion}/{d.integrity.latestVersion} · {d.integrity.accounts.toLocaleString()} accounts · {d.integrity.ledgerRows.toLocaleString()} ledger rows · {d.integrity.ledgerPoints.toLocaleString()} points · {d.integrity.erasures} erasures</span>
            </div>
            {d.integrity.issues.length > 0 && (
              <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs text-red">{d.integrity.issues.map((i) => <li key={i.check}>{i.check}: {i.count}</li>)}</ul>
            )}
            <p className="mt-2 text-[11px] text-text-dim">Every total is checked against the append-only ledger. If this fails, do not edit rows: see RUNBOOK → Rewards data.</p>
          </div>
        )}
      </Section>

      <Section title={d.database ? `Database · ${bytes(d.database.sizeBytes)}` : 'Database'}>
        {!d.database ? <p className="px-4 py-4 text-sm text-text-muted">Needs the database.</p> : (
          <ul className="grid grid-cols-1 divide-y divide-border text-xs sm:grid-cols-2 sm:divide-y-0">
            {d.database.tables.map((t) => (
              <li key={t.name} className="flex justify-between px-4 py-1.5 sm:border-b sm:border-border/60"><span className="font-data text-text-muted">{t.name}</span><span className="font-data tabular-nums">{t.rows.toLocaleString()}</span></li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
