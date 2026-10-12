'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import { AlertTriangle, Check, Download, ExternalLink, RefreshCw, X } from 'lucide-react';
import { useCloudSync } from '@/lib/cloud-sync';
import { usePolymarketWalletClient } from '@/hooks/use-polymarket-wallet-client';
import { downloadCsv } from '@/lib/csv';
import { fmtFundingRate, fmtPrice, fmtUsd } from '@/lib/format-market';
import { pushToast } from '@/lib/toast-store';
import { Button, Card, Input, PageHeader, Skeleton, Tabs } from '@/components/ui';
import { ActivityOverview } from '@/components/admin/overview';
import { UsersPanel } from '@/components/admin/users';
import { DataPanel } from '@/components/admin/data';

type DayPoint = { day: string; value: number };
interface MarketRow {
  id: string; symbol: string; assetClass: string; mark: number; change24h: number | null; volume24h: number;
  openInterestUsd: number; fundingRate: number; basisBps: number | null; maxLeverage: number; flags: string[];
}
interface Summary {
  address: string;
  role: 'operator' | 'viewer';
  ops: { tradingPaused: boolean; walletSetupPaused: boolean; notice: string | null };
  controlsConfigured: boolean;
  config: { key: string; label: string; ok: boolean }[];
  geo: { blocked: string[] };
  deployment: { environment: string; commit: string | null; branch: string | null; region: string | null; version: string | null };
  markets: { rows: MarketRow[]; classes: { assetClass: string; markets: number; volume24h: number; openInterestUsd: number }[]; totals: { count: number; volume24h: number; openInterest: number; flagged: number } } | null;
  db: { rewardsAccounts: number; newAccounts7d: number; activeTraders7d: number; reportedVolume7d: number; syncWallets: number } | null;
  growth: { signups: DayPoint[]; reportedVolume: DayPoint[]; events: Record<string, DayPoint[]>; topTraders: { address: string; volume: number; fills: number }[]; topReferrers: { address: string; referred: number }[] } | null;
  generatedAt: number;
}
interface HealthCheck { key: string; label: string; status: 'ok' | 'degraded' | 'down' | 'not configured'; latencyMs: number | null; detail: string | null }
interface AuditEntry { at: string; address: string; action: string; detail: Record<string, unknown> }
interface SentryData {
  status: 'ok' | 'no_token' | 'forbidden' | 'error'; message?: string;
  errors24h: number | null; errorsLastHour: number | null; hourly: { at: string; count: number }[]; spike: boolean;
  issues: { title: string; culprit: string | null; count: number; users: number; lastSeen: string; level: string; link: string }[];
}

const TABS = [
  { id: 'overview', label: 'Overview' }, { id: 'users', label: 'Users' }, { id: 'markets', label: 'Markets' },
  { id: 'rewards', label: 'Rewards' }, { id: 'system', label: 'System' }, { id: 'data', label: 'Data & backups' },
  { id: 'controls', label: 'Controls' }, { id: 'audit', label: 'Audit log' },
] as const;
type TabId = (typeof TABS)[number]['id'];

const EVENT_LABELS: Record<string, string> = {
  wallet_create_signed: 'Wallet creations signed',
  gasless_tx_signed: 'Gasless transactions signed',
  funding_sign_in: 'Wallet setup sign-ins',
  sync_sign_in: 'Sync sign-ins',
  rewards_join: 'Rewards joins',
  admin_control: 'Operator changes',
};

const QUICK_LINKS = [
  { label: 'Vercel', href: 'https://vercel.com/dashboard' },
  { label: 'Sentry', href: 'https://sentry.io' },
  { label: 'Neon', href: 'https://console.neon.tech' },
  { label: 'Privy', href: 'https://dashboard.privy.io' },
  { label: 'Polymarket builder', href: 'https://polymarket.com/settings?tab=builder' },
  { label: 'GitHub', href: 'https://github.com/0xpranayyy/polyperp' },
  { label: 'Runbook', href: 'https://github.com/0xpranayyy/polyperp/blob/master/docs/RUNBOOK.md' },
];

const sum = (pts: DayPoint[] | undefined) => (pts ?? []).reduce((s, p) => s + p.value, 0);

function Tile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'good' | 'warn' | 'bad' }) {
  return (
    <div className="min-w-0 px-4 py-3.5">
      <dt className="truncate text-xs text-text-muted">{label}</dt>
      <dd className={clsx('mt-1 truncate font-data text-lg font-semibold tabular-nums', tone === 'good' && 'text-green', tone === 'warn' && 'text-amber-300', tone === 'bad' && 'text-red')}>{value}</dd>
      {sub && <dd className="truncate text-[11px] text-text-dim">{sub}</dd>}
    </div>
  );
}

function Section({ title, children, actions }: { title: string; children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <Card padding={false}>
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-2.5">
        <h2 className="text-xs font-semibold">{title}</h2>{actions}
      </div>
      {children}
    </Card>
  );
}

/** Thirty daily bars with a hover readout. */
function DayBars({ points, format }: { points: DayPoint[]; format: (v: number) => string }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1e-9, ...points.map((p) => p.value));
  const hp = hover != null ? points[hover] : null;
  return (
    <div className="px-4 pb-3 pt-2">
      <p className="mb-1 h-4 text-[11px] text-text-dim">{hp ? `${hp.day}: ${format(hp.value)}` : `${points[0]?.day ?? ''} to ${points.at(-1)?.day ?? ''}`}</p>
      <div className="flex h-20 items-end gap-[2px]" onPointerLeave={() => setHover(null)}>
        {points.map((p, i) => (
          <div key={p.day} onPointerEnter={() => setHover(i)} title={`${p.day}: ${format(p.value)}`}
            className={clsx('flex-1 rounded-sm bg-white/60 transition-opacity', hover != null && hover !== i && 'opacity-40')}
            style={{ height: `${Math.max(2, (p.value / max) * 100)}%` }} />
        ))}
      </div>
    </div>
  );
}

function StatusDot({ status }: { status: HealthCheck['status'] }) {
  return <span aria-hidden="true" className={clsx('inline-block h-2 w-2 rounded-full', status === 'ok' && 'bg-green', status === 'degraded' && 'bg-amber-300', status === 'down' && 'bg-red', status === 'not configured' && 'bg-white/25')} />;
}

function Controls({ data, onChanged }: { data: Summary; onChanged: () => void }) {
  const [reason, setReason] = useState('');
  const [notice, setNotice] = useState(data.ops.notice ?? '');
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ label: string; change: Record<string, unknown> } | null>(null);
  const canAct = data.role === 'operator' && data.controlsConfigured;

  const apply = async (label: string, change: Record<string, unknown>) => {
    setBusy(label);
    try {
      const res = await fetch('/api/admin/controls', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ change, reason }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error === 'reason_required' ? 'Write a reason of at least 5 characters.' : body.error ?? `HTTP ${res.status}`);
      pushToast(`${label}: applied. Takes effect within about 10 seconds.`, 'success');
      setConfirm(null);
      setReason('');
      onChanged();
    } catch (e) {
      pushToast(e instanceof Error ? e.message : 'Change failed', 'error');
    } finally { setBusy(null); }
  };

  const switches = [
    { key: 'tradingPaused', label: data.ops.tradingPaused ? 'Resume new orders' : 'Pause new orders', on: data.ops.tradingPaused, change: { tradingPaused: !data.ops.tradingPaused }, desc: 'Blocks new and position-increasing orders. Closing and cancelling always work.' },
    { key: 'walletSetupPaused', label: data.ops.walletSetupPaused ? 'Resume wallet setup' : 'Pause wallet setup', on: data.ops.walletSetupPaused, change: { walletSetupPaused: !data.ops.walletSetupPaused }, desc: 'Stops new Polymarket wallet creation and gasless funding.' },
  ];

  return (
    <div className="space-y-4">
      {!data.controlsConfigured && (
        <Card className="space-y-2 text-sm text-text-muted">
          <p>The switches below are read from the Edge Config store <span className="font-data text-white">perpsx-ops</span>. To keep a full-access Vercel token off the production server, they are changed in Vercel, not here: Vercel → Storage → <span className="font-data text-white">perpsx-ops</span> → Items, set <span className="font-data text-white">opsPauseTrading</span>, <span className="font-data text-white">opsPauseWalletSetup</span> (true/false) or <span className="font-data text-white">opsNotice</span> (text). The site picks it up within about 10 seconds, without a deploy.</p>
          <a className="inline-flex items-center gap-1 text-xs text-white underline-offset-2 hover:underline" href="https://vercel.com/dashboard/stores" target="_blank" rel="noreferrer">Open Vercel Storage<ExternalLink aria-hidden="true" size={11} /></a>
          <p className="text-xs">Changes made in Vercel are recorded in Vercel&apos;s own activity log, not in this audit log; note the reason in the incident log in the runbook.</p>
        </Card>
      )}
      {data.role !== 'operator' && <Card className="text-sm text-text-muted">You can view controls. Changing them needs an operator wallet (OPERATOR_ADDRESSES).</Card>}
      <Section title="Pause switches">
        <ul className="divide-y divide-border">
          {switches.map((s) => (
            <li key={s.key} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
              <div className="min-w-0">
                <p className="flex items-center gap-2 text-sm font-medium">
                  <span className={clsx('rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase', s.on ? 'bg-red/15 text-red' : 'bg-green/10 text-green')}>{s.on ? 'Paused' : 'Open'}</span>
                  {s.key === 'tradingPaused' ? 'New orders' : 'Wallet setup and gasless funding'}
                </p>
                <p className="mt-0.5 text-xs text-text-dim">{s.desc}</p>
              </div>
              <Button size="sm" variant={s.on ? 'secondary' : 'danger'} disabled={!canAct} onClick={() => setConfirm({ label: s.label, change: s.change })}>{s.label}</Button>
            </li>
          ))}
        </ul>
      </Section>
      <Section title="Site notice">
        <div className="space-y-3 p-4">
          <Input label="Shown on every page (max 280 characters, empty to clear)" value={notice} maxLength={280} onChange={(e) => setNotice(e.target.value)} placeholder="Scheduled maintenance at 14:00 UTC." />
          <Button size="sm" variant="secondary" disabled={!canAct || notice === (data.ops.notice ?? '')} onClick={() => setConfirm({ label: notice ? 'Update notice' : 'Clear notice', change: { notice } })}>
            {notice ? 'Publish notice' : 'Clear notice'}
          </Button>
        </div>
      </Section>
      {confirm && (
        <Card className="space-y-3 border-amber-400/40">
          <p className="flex items-center gap-2 text-sm font-semibold"><AlertTriangle aria-hidden="true" size={15} className="text-amber-300" />Confirm: {confirm.label}</p>
          <Input label="Reason (saved in the audit log)" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Relayer outage, waiting on Polymarket" />
          <div className="flex gap-2">
            <Button size="sm" variant="danger" loading={busy === confirm.label} disabled={reason.trim().length < 5} onClick={() => void apply(confirm.label, confirm.change)}>Apply</Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirm(null)}>Cancel</Button>
          </div>
        </Card>
      )}
    </div>
  );
}

function EmailBroadcast({ role }: { role: 'operator' | 'viewer' }) {
  const [info, setInfo] = useState<{ enabled: boolean; total?: number; verified?: number; productOptIn?: number; ownEmailVerified?: boolean } | null>(null);
  const [title, setTitle] = useState('');
  const [intro, setIntro] = useState('');
  const [items, setItems] = useState('');
  const [ctaLabel, setCtaLabel] = useState('Open the terminal');
  const [ctaUrl, setCtaUrl] = useState('https://www.perpsxdex.xyz/trade/6');
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);
  useEffect(() => { void fetch('/api/admin/email', { cache: 'no-store', credentials: 'same-origin' }).then((r) => r.ok ? r.json() : null).then(setInfo).catch(() => undefined); }, []);

  const send = async (test: boolean) => {
    setBusy(test ? 'test' : 'all');
    try {
      const parsed = items.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const [t, ...rest] = l.split(':'); return { title: t.trim(), body: rest.join(':').trim() || t.trim() }; });
      const res = await fetch('/api/admin/email', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ test, title, intro, items: parsed, ctaLabel, ctaUrl }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
      pushToast(test ? 'Test sent to your email' : `Sent to ${body.sent} subscribers${body.failed ? `, ${body.failed} failed` : ''}`, 'success');
      setConfirmAll(false);
    } catch (e) { pushToast(e instanceof Error ? e.message.replace(/_/g, ' ') : 'Send failed', 'error'); }
    finally { setBusy(null); }
  };

  if (!info) return null;
  return (
    <Section title="Email">
      {!info.enabled ? <p className="px-4 py-4 text-sm text-text-muted">Email needs RESEND_API_KEY, EMAIL_FROM, a database and the session secret.</p> : (
        <>
          <dl className="grid grid-cols-3 divide-x divide-border border-b border-border">
            <Tile label="Addresses" value={String(info.total ?? 0)} />
            <Tile label="Confirmed" value={String(info.verified ?? 0)} />
            <Tile label="Product news opt-in" value={String(info.productOptIn ?? 0)} />
          </dl>
          <div className="space-y-3 p-4">
            <p className="text-xs text-text-dim">Send a product update to everyone who opted in to product news. Send a test to yourself first{info.ownEmailVerified ? '' : ' (confirm your own email in Settings → Alerts)'}.</p>
            <Input label="Subject and headline" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder="Trade journal and a market screener" />
            <Input label="Intro" value={intro} maxLength={400} onChange={(e) => setIntro(e.target.value)} placeholder="Two tools that make the terminal faster to use." />
            <label className="block text-xs text-text-muted">Items, one per line as &ldquo;Title: description&rdquo;
              <textarea value={items} onChange={(e) => setItems(e.target.value)} rows={4} className="mt-1 w-full rounded-[var(--radius-control)] border border-white/[0.09] bg-white/[0.03] px-3 py-2 text-sm text-white focus:border-brand/50 focus:outline-none" placeholder={'Trade journal: Notes and tags on every closed trade.\nScreener: Find movers and funding extremes.'} />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <Input label="Button label" value={ctaLabel} onChange={(e) => setCtaLabel(e.target.value)} />
              <Input label="Button link (https)" value={ctaUrl} onChange={(e) => setCtaUrl(e.target.value)} />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" loading={busy === 'test'} disabled={role !== 'operator' || !info.ownEmailVerified || !title || !intro} onClick={() => void send(true)}>Send test to me</Button>
              {!confirmAll
                ? <Button size="sm" variant="danger" disabled={role !== 'operator' || !title || !intro || !info.productOptIn} onClick={() => setConfirmAll(true)}>Send to {info.productOptIn ?? 0} subscribers</Button>
                : <><Button size="sm" variant="danger" loading={busy === 'all'} onClick={() => void send(false)}>Confirm: send now</Button><Button size="sm" variant="ghost" onClick={() => setConfirmAll(false)}>Cancel</Button></>}
            </div>
          </div>
        </>
      )}
    </Section>
  );
}

/** Internal team dashboard. Not linked from the app; access is by wallet allow-list. */
export default function AdminPage() {
  const [tab, setTab] = useState<TabId>('overview');
  const [data, setData] = useState<Summary | null>(null);
  const [health, setHealth] = useState<{ checks: HealthCheck[]; checkedAt: number } | null>(null);
  const [audit, setAudit] = useState<{ entries: AuditEntry[]; available: boolean } | null>(null);
  const [sentry, setSentry] = useState<SentryData | null>(null);
  const [state, setState] = useState<'loading' | 'ok' | 'sign-in' | 'forbidden' | 'off' | 'error'>('loading');
  const [marketFilter, setMarketFilter] = useState<'all' | 'flagged'>('flagged');
  const { walletClient, address } = usePolymarketWalletClient();
  const [busy, setBusy] = useState(false);
  const [openUser, setOpenUser] = useState<string | null>(null);
  const [auditQuery, setAuditQuery] = useState('');

  const load = useCallback(async () => {
    const res = await fetch('/api/admin/summary', { cache: 'no-store', credentials: 'same-origin' }).catch(() => null);
    if (!res) { setState('error'); return; }
    if (res.status === 401) { setState('sign-in'); return; }
    if (res.status === 403) { setState('forbidden'); return; }
    if (res.status === 404) { setState('off'); return; }
    if (!res.ok) { setState('error'); return; }
    setData(await res.json());
    setState('ok');
  }, []);
  const loadHealth = useCallback(async () => {
    setHealth(null);
    const res = await fetch('/api/admin/health', { cache: 'no-store', credentials: 'same-origin' }).catch(() => null);
    if (res?.ok) setHealth(await res.json());
  }, []);
  const loadSentry = useCallback(async () => {
    const res = await fetch('/api/admin/sentry', { cache: 'no-store', credentials: 'same-origin' }).catch(() => null);
    if (res?.ok) setSentry(await res.json());
  }, []);
  const loadAudit = useCallback(async () => {
    const res = await fetch('/api/admin/audit', { cache: 'no-store', credentials: 'same-origin' }).catch(() => null);
    if (res?.ok) setAudit(await res.json());
  }, []);

  useEffect(() => { void load(); }, [load]);
  // Refresh the summary every minute while the page is open.
  useEffect(() => { if (state !== 'ok') return; const t = setInterval(() => void load(), 60_000); return () => clearInterval(t); }, [state, load]);
  useEffect(() => { if (state === 'ok' && (tab === 'system' || tab === 'overview') && !health) void loadHealth(); }, [state, tab, health, loadHealth]);
  useEffect(() => { if (state === 'ok' && tab === 'audit') void loadAudit(); }, [state, tab, loadAudit]);
  useEffect(() => { if (state === 'ok' && !sentry) void loadSentry(); }, [state, sentry, loadSentry]);

  const signIn = async () => {
    if (!walletClient || !address) return;
    setBusy(true);
    try { await useCloudSync.getState().signIn(walletClient, address); await load(); }
    catch (e) { pushToast(e instanceof Error ? e.message : 'Sign-in failed', 'error'); }
    finally { setBusy(false); }
  };

  const marketRows = useMemo(() => (data?.markets?.rows ?? []).filter((r) => marketFilter === 'all' || r.flags.length > 0), [data, marketFilter]);
  const down = health?.checks.filter((c) => c.status === 'down').length ?? 0;
  const degraded = health?.checks.filter((c) => c.status === 'degraded').length ?? 0;
  const missingConfig = data?.config.filter((c) => !c.ok).length ?? 0;

  return (
    <div className="mx-auto max-w-[1200px] px-4 pb-16 pt-5 sm:pt-8">
      <PageHeader title="Team dashboard" description="Operations, markets, users and system health. Internal only."
        actions={state === 'ok' ? <Button variant="ghost" size="sm" onClick={() => { void load(); void loadHealth(); }}><RefreshCw aria-hidden="true" size={14} />Refresh</Button> : undefined} />

      {state === 'loading' && <Skeleton className="h-48 w-full" />}
      {state === 'off' && <Card><p className="text-sm text-text-muted">The dashboard is off. Set ADMIN_ADDRESSES (viewers) or OPERATOR_ADDRESSES (operators) on the server to enable it.</p></Card>}
      {state === 'forbidden' && <Card><p className="text-sm text-text-muted">This wallet is not on the team list.</p></Card>}
      {state === 'error' && <Card><p className="text-sm text-text-muted">Could not load the dashboard. <button className="underline" onClick={() => void load()}>Retry</button></p></Card>}
      {state === 'sign-in' && (
        <Card className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-text-muted">Sign in with a team wallet (one signature, no transaction).</p>
          <Button size="sm" loading={busy} disabled={!walletClient} onClick={() => void signIn()}>{walletClient ? 'Sign in' : 'Connect a wallet first'}</Button>
        </Card>
      )}

      {state === 'ok' && data && (
        <div className="space-y-5">
          {/* Status strip: what needs attention, first. */}
          <div className="flex flex-wrap gap-2 text-xs">
            {[
              { show: data.ops.tradingPaused, text: 'New orders are paused', tone: 'bad' },
              { show: data.ops.walletSetupPaused, text: 'Wallet setup is paused', tone: 'bad' },
              { show: down > 0, text: `${down} service${down > 1 ? 's' : ''} down`, tone: 'bad' },
              { show: degraded > 0, text: `${degraded} slow`, tone: 'warn' },
              { show: !!sentry?.spike, text: `Error spike: ${sentry?.errorsLastHour} in the last hour`, tone: 'bad' },
              { show: (data.markets?.totals.flagged ?? 0) > 0, text: `${data.markets?.totals.flagged} markets flagged`, tone: 'warn' },
              { show: missingConfig > 0, text: `${missingConfig} config items missing`, tone: 'warn' },
            ].filter((s) => s.show).map((s) => (
              <span key={s.text} className={clsx('rounded-full border px-2.5 py-1', s.tone === 'bad' ? 'border-red/40 text-red' : 'border-amber-300/40 text-amber-300')}>{s.text}</span>
            ))}
            <span className="rounded-full border border-border px-2.5 py-1 text-text-muted">{data.role === 'operator' ? 'Operator' : 'Viewer'} · {data.deployment.environment}{data.deployment.commit ? ` · ${data.deployment.commit}` : ''}</span>
          </div>

          <div className="-mx-4 overflow-x-auto px-4 scrollbar-none">
            <Tabs label="Dashboard section" tabs={TABS.map((t) => ({ id: t.id, label: t.label }))} active={tab} onChange={(id) => setTab(id as TabId)} />
          </div>

          {tab === 'overview' && (
            <>
              <ActivityOverview onOpenUser={(a) => { setOpenUser(a); setTab('users'); }} />
              <Section title="Quick links">
                <div className="flex flex-wrap gap-2 p-4">
                  {QUICK_LINKS.map((l) => (
                    <a key={l.label} href={l.href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 text-xs text-text-muted transition-colors hover:text-white focus-ring">
                      {l.label}<ExternalLink aria-hidden="true" size={11} />
                    </a>
                  ))}
                </div>
              </Section>
            </>
          )}

          {tab === 'markets' && data.markets && (
            <>
              <Section title="Polymarket Perps (all traders)">
                {data.markets ? (
                  <dl className="grid grid-cols-2 divide-border sm:grid-cols-4 sm:divide-x">
                    <Tile label="Markets" value={String(data.markets.totals.count)} sub={`${data.markets.totals.flagged} flagged`} tone={data.markets.totals.flagged ? 'warn' : undefined} />
                    <Tile label="24h volume" value={fmtUsd(data.markets.totals.volume24h)} />
                    <Tile label="Open interest" value={fmtUsd(data.markets.totals.openInterest)} />
                    <Tile label="Services" value={health ? `${health.checks.filter((c) => c.status === 'ok').length}/${health.checks.filter((c) => c.status !== 'not configured').length} healthy` : '…'} tone={down ? 'bad' : degraded ? 'warn' : 'good'} />
                  </dl>
                ) : <p className="px-4 py-4 text-sm text-text-muted">Polymarket&apos;s public API did not answer.</p>}
              </Section>
              <Section title="By asset class">
                <dl className="grid grid-cols-2 divide-border sm:grid-cols-4 sm:divide-x">
                  {data.markets.classes.map((c) => <Tile key={c.assetClass} label={`${c.assetClass} · ${c.markets} markets`} value={fmtUsd(c.volume24h)} sub={`OI ${fmtUsd(c.openInterestUsd)}`} />)}
                </dl>
              </Section>
              <Section title={`Markets (${marketRows.length})`} actions={
                <div className="flex items-center gap-2">
                  <Tabs size="sm" label="Market filter" tabs={[{ id: 'flagged', label: 'Flagged' }, { id: 'all', label: 'All' }]} active={marketFilter} onChange={(id) => setMarketFilter(id as 'all' | 'flagged')} />
                  <Button size="sm" variant="ghost" onClick={() => downloadCsv(`perpsx-markets-${new Date().toISOString().slice(0, 10)}.csv`,
                    ['symbol', 'asset_class', 'mark', 'change_24h_pct', 'volume_24h_usd', 'open_interest_usd', 'funding_rate', 'basis_bps', 'max_leverage', 'flags'],
                    data.markets!.rows.map((r) => [r.symbol, r.assetClass, String(r.mark), r.change24h?.toFixed(2) ?? '', r.volume24h.toFixed(0), r.openInterestUsd.toFixed(0), String(r.fundingRate), r.basisBps?.toFixed(1) ?? '', String(r.maxLeverage), r.flags.join(' ')]))}>
                    <Download aria-hidden="true" size={13} />CSV
                  </Button>
                </div>}>
                {marketRows.length === 0 ? <p className="px-4 py-6 text-center text-sm text-text-muted">No markets flagged.</p> : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[760px] text-sm">
                      <thead className="text-left text-xs text-text-muted">
                        <tr className="border-b border-border">{['Market', 'Mark', '24h', 'Volume', 'Open interest', 'Funding', 'Basis', 'Flags'].map((h) => <th key={h} className="px-4 py-2 font-medium">{h}</th>)}</tr>
                      </thead>
                      <tbody className="divide-y divide-border font-data tabular-nums">
                        {marketRows.map((r) => (
                          <tr key={r.id}>
                            <td className="px-4 py-2 font-sans font-medium">{r.symbol}<span className="ml-2 text-[11px] text-text-dim">{r.assetClass}</span></td>
                            <td className="px-4 py-2">${fmtPrice(r.mark, 2)}</td>
                            <td className={clsx('px-4 py-2', r.change24h == null ? 'text-text-dim' : r.change24h >= 0 ? 'text-green' : 'text-red')}>{r.change24h == null ? '—' : `${r.change24h >= 0 ? '+' : ''}${r.change24h.toFixed(2)}%`}</td>
                            <td className="px-4 py-2">{fmtUsd(r.volume24h)}</td>
                            <td className="px-4 py-2">{fmtUsd(r.openInterestUsd)}</td>
                            <td className={clsx('px-4 py-2', r.fundingRate > 0 ? 'text-red' : r.fundingRate < 0 ? 'text-green' : '')}>{fmtFundingRate(r.fundingRate)}</td>
                            <td className="px-4 py-2">{r.basisBps == null ? '—' : `${r.basisBps.toFixed(1)} bps`}</td>
                            <td className="px-4 py-2 font-sans">{r.flags.map((f) => <span key={f} className="mr-1 rounded-md bg-amber-300/10 px-1.5 py-0.5 text-[10px] text-amber-300">{f}</span>)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Section>
            </>
          )}

          {tab === 'users' && <UsersPanel role={data.role} openAddress={openUser} onOpen={setOpenUser} />}

          {tab === 'data' && <DataPanel />}

          {tab === 'rewards' && (
            data.growth ? (
              <>
                <div className="grid gap-4 md:grid-cols-2">
                  <Section title={`Rewards signups, 30 days (${sum(data.growth.signups)})`}><DayBars points={data.growth.signups} format={(v) => String(v)} /></Section>
                  <Section title={`Reported volume, 30 days (${fmtUsd(sum(data.growth.reportedVolume))})`}><DayBars points={data.growth.reportedVolume} format={fmtUsd} /></Section>
                </div>
                <Section title="Server events, 30 days">
                  {Object.keys(data.growth.events).length === 0 ? <p className="px-4 py-6 text-center text-sm text-text-muted">No events recorded yet. Wallet creations, gasless transactions and sign-ins are counted here (counts only, no addresses).</p> : (
                    <div className="grid gap-x-4 md:grid-cols-2">
                      {Object.entries(data.growth.events).map(([type, pts]) => (
                        <div key={type}><p className="px-4 pt-3 text-xs text-text-muted">{EVENT_LABELS[type] ?? type} · <span className="font-data tabular-nums text-white">{sum(pts)}</span></p><DayBars points={pts} format={(v) => String(v)} /></div>
                      ))}
                    </div>
                  )}
                </Section>
                <div className="grid gap-4 md:grid-cols-2">
                  <Section title="Top traders, 7 days (reported)">
                    <ul className="divide-y divide-border text-sm">
                      {data.growth.topTraders.length === 0 ? <li className="px-4 py-4 text-text-muted">No reported fills yet.</li> : data.growth.topTraders.map((t, i) => (
                        <li key={t.address} className="flex justify-between px-4 py-2"><span><span className="mr-2 text-text-dim">{i + 1}</span><span className="font-data">{t.address}</span></span><span className="font-data tabular-nums">{fmtUsd(t.volume)} <span className="text-text-dim">· {t.fills} fills</span></span></li>
                      ))}
                    </ul>
                  </Section>
                  <Section title="Top referrers">
                    <ul className="divide-y divide-border text-sm">
                      {data.growth.topReferrers.length === 0 ? <li className="px-4 py-4 text-text-muted">No referrals yet.</li> : data.growth.topReferrers.map((r, i) => (
                        <li key={r.address} className="flex justify-between px-4 py-2"><span><span className="mr-2 text-text-dim">{i + 1}</span><span className="font-data">{r.address}</span></span><span className="font-data tabular-nums">{r.referred}</span></li>
                      ))}
                    </ul>
                  </Section>
                </div>
              </>
            ) : <Card><p className="text-sm text-text-muted">Rewards metrics need the database (DATABASE_URL).</p></Card>
          )}

          {tab === 'system' && (
            <>
              <Section title="Services" actions={<Button size="sm" variant="ghost" onClick={() => void loadHealth()}><RefreshCw aria-hidden="true" size={13} />Check now</Button>}>
                {!health ? <div className="p-4"><Skeleton className="h-32 w-full" /></div> : (
                  <ul className="divide-y divide-border">
                    {health.checks.map((c) => (
                      <li key={c.key} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-0.5 px-4 py-2.5 text-sm sm:grid-cols-[1.2fr_0.6fr_1.4fr]">
                        <span className="flex items-center gap-2"><StatusDot status={c.status} />{c.label}</span>
                        <span className={clsx('text-right font-data tabular-nums sm:text-left', c.status === 'degraded' && 'text-amber-300')}>{c.latencyMs != null ? `${c.latencyMs} ms` : c.status}</span>
                        <span className="col-span-2 truncate text-xs text-text-dim sm:col-span-1">{c.detail ?? ''}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {health && <p className="border-t border-border px-4 py-2 text-[11px] text-text-dim">Checked {new Date(health.checkedAt).toLocaleTimeString()} from this server. Slow means over 1.5 s.</p>}
              </Section>
              <Section title="Errors (Sentry)" actions={<Button size="sm" variant="ghost" onClick={() => { setSentry(null); void loadSentry(); }}><RefreshCw aria-hidden="true" size={13} />Refresh</Button>}>
                {!sentry ? <div className="p-4"><Skeleton className="h-24 w-full" /></div> : sentry.status !== 'ok' ? (
                  <p className="px-4 py-4 text-sm text-text-muted">{sentry.message ?? 'Sentry is unavailable.'}</p>
                ) : (
                  <>
                    <dl className="grid grid-cols-2 divide-border sm:grid-cols-3 sm:divide-x">
                      <Tile label="Errors, 24h" value={(sentry.errors24h ?? 0).toLocaleString()} />
                      <Tile label="Last hour" value={(sentry.errorsLastHour ?? 0).toLocaleString()} tone={sentry.spike ? 'bad' : undefined} sub={sentry.spike ? 'Spike' : undefined} />
                      <Tile label="Open issues shown" value={String(sentry.issues.length)} />
                    </dl>
                    {sentry.hourly.length > 0 && <DayBars points={sentry.hourly.map((h) => ({ day: new Date(h.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), value: h.count }))} format={(v) => `${v} errors`} />}
                    {sentry.issues.length === 0 ? <p className="border-t border-border px-4 py-4 text-sm text-text-muted">No unresolved issues.</p> : (
                      <ul className="divide-y divide-border border-t border-border text-sm">
                        {sentry.issues.map((i) => (
                          <li key={i.link || i.title} className="grid gap-1 px-4 py-2.5 sm:grid-cols-[1fr_auto]">
                            <span className="min-w-0">
                              <a href={i.link} target="_blank" rel="noreferrer" className="block truncate font-medium hover:underline">{i.title}</a>
                              {i.culprit && <span className="block truncate text-xs text-text-dim">{i.culprit}</span>}
                            </span>
                            <span className="font-data text-xs tabular-nums text-text-muted">{i.count.toLocaleString()} events · {i.users} users</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </>
                )}
              </Section>
              <Section title="Configuration">
                <ul className="divide-y divide-border">
                  {data.config.map((c) => (
                    <li key={c.key} className="flex items-center justify-between px-4 py-2.5 text-sm">
                      <span>{c.label}</span>
                      <span className={clsx('flex items-center gap-1.5 text-xs', c.ok ? 'text-green' : 'text-amber-300')}>{c.ok ? <Check aria-hidden="true" size={14} /> : <X aria-hidden="true" size={14} />}{c.ok ? 'Set' : 'Missing'}</span>
                    </li>
                  ))}
                </ul>
              </Section>
              <Section title="Deployment and compliance">
                <dl className="grid grid-cols-2 divide-border sm:grid-cols-4 sm:divide-x">
                  <Tile label="Environment" value={data.deployment.environment} />
                  <Tile label="Commit" value={data.deployment.commit ?? '—'} sub={data.deployment.branch ?? undefined} />
                  <Tile label="Region" value={data.deployment.region ?? '—'} />
                  <Tile label="Blocked countries" value={data.geo.blocked.length ? String(data.geo.blocked.length) : 'None'} sub={data.geo.blocked.join(', ') || 'Set GEO_BLOCKED_COUNTRIES'} tone={data.geo.blocked.length ? undefined : 'warn'} />
                </dl>
              </Section>
            </>
          )}

          {tab === 'controls' && (
            <div className="space-y-4">
              <Controls data={data} onChanged={() => { setTimeout(() => void load(), 1500); void loadAudit(); }} />
              <EmailBroadcast role={data.role} />
            </div>
          )}

          {tab === 'audit' && (
            <Section title="Audit log" actions={audit?.entries.length ? <div className="flex items-center gap-2"><input value={auditQuery} onChange={(e) => setAuditQuery(e.target.value)} placeholder="Filter by wallet, action or reason" aria-label="Filter audit log" className="h-8 w-56 rounded-md border border-white/[0.09] bg-white/[0.03] px-2 text-xs focus:border-brand/50 focus:outline-none" /><Button size="sm" variant="ghost" onClick={() => downloadCsv(`perpsx-audit-${new Date().toISOString().slice(0, 10)}.csv`, ['time', 'wallet', 'action', 'detail'], audit.entries.map((e) => [e.at, e.address, e.action, JSON.stringify(e.detail)]))}><Download aria-hidden="true" size={13} />CSV</Button></div> : undefined}>
              {!audit ? <div className="p-4"><Skeleton className="h-24 w-full" /></div> : !audit.available ? <p className="px-4 py-6 text-center text-sm text-text-muted">The audit log needs the database (DATABASE_URL).</p>
                : audit.entries.length === 0 ? <p className="px-4 py-6 text-center text-sm text-text-muted">No operator actions yet.</p> : (
                <ul className="divide-y divide-border text-sm">
                  {audit.entries.filter((e) => !auditQuery.trim() || JSON.stringify(e).toLowerCase().includes(auditQuery.trim().toLowerCase())).map((e, i) => (
                    <li key={i} className="grid gap-1 px-4 py-2.5 sm:grid-cols-[180px_150px_1fr]">
                      <span className="font-data text-xs text-text-muted">{new Date(e.at).toLocaleString()}</span>
                      <span className="font-data text-xs">{e.address.slice(0, 6)}…{e.address.slice(-4)}</span>
                      <span className="min-w-0"><span className="font-medium">{e.action.replace(/_/g, ' ')}</span>{typeof e.detail.target === 'string' && <button type="button" className="ml-1 font-data text-text-dim underline-offset-2 hover:text-white hover:underline" onClick={() => { setOpenUser(e.detail.target as string); setTab('users'); }}>{(e.detail.target as string).slice(0, 6)}…{(e.detail.target as string).slice(-4)}</button>}{typeof e.detail.reason === 'string' && <span className="text-text-muted"> · {e.detail.reason}</span>}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          )}

          <p className="text-[11px] text-text-dim">Signed in as {data.address} ({data.role}) · updated {new Date(data.generatedAt).toLocaleTimeString()} · refreshes every minute</p>
        </div>
      )}
    </div>
  );
}
