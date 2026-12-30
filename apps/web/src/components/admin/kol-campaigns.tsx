'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Copy, Download, ExternalLink, Pause, Play, Plus, Search } from 'lucide-react';
import { Button, Card, Input, Skeleton } from '@/components/ui';
import { Dialog } from '@/components/ui/dialog';
import { downloadCsv } from '@/lib/csv';
import { fmtUsd } from '@/lib/format-market';
import { pushToast } from '@/lib/toast-store';
import { Section } from './shared';

type LinkRow = { id: number; code: string; displayCode?: string; label: string; platform: string; destinationPath: string; active: boolean; clicks: number; signups: number; authenticatedAccounts: number; orderWallets: number; reportedFills: number; reportedVolume: number; attributedReceiptFills: number | null; attributedReceiptVolume: number | null; attributedReceiptBuyFills: number | null; attributedReceiptSellFills: number | null; attributedReceiptBuyNotional: number | null; attributedReceiptSellNotional: number | null; attributedReceiptMakerFills: number | null; attributedReceiptTakerFills: number | null; betaAdmissions: number; createdAt: string };
type InviteBatch = { id: number; count: number; codeCount: number; maxRedemptions: number; mode: 'single_use' | 'shared'; redeemed: number; available: number; linkId: number | null; expiresAt: string | null; createdAt: string };
type CampaignRow = {
  id: number; creatorId: number; creatorName: string; creatorSlug: string; creatorStatus: string;
  name: string; platform: string; status: string; startsAt: string | null; endsAt: string | null; createdAt: string;
  clicks: number; signups: number; authenticatedAccounts: number; connectedWallets: number; orderWallets: number;
  reportedFillWallets: number; reportedFills: number; reportedVolume: number;
  attributedReceiptTraders: number | null; attributedReceiptFills: number | null; attributedReceiptVolume: number | null;
  attributedReceiptBuyFills: number | null; attributedReceiptSellFills: number | null; attributedReceiptBuyNotional: number | null; attributedReceiptSellNotional: number | null; attributedReceiptMakerFills: number | null; attributedReceiptTakerFills: number | null;
  betaAdmissions: number; links: LinkRow[];
};
type Creator = { id: number; name: string; slug: string; status: string };
type KolOverview = { id: number; name: string; slug: string; status: string; campaigns: number; codes: number; referredUsers: number; authenticatedAccounts: number; clickRequests: number; betaAdmissions: number; reportedOrders: number; reportedFills: number; reportedVolume: number; verifiedTraders: number | null; verifiedFills: number | null; verifiedVolume: number | null; depositors: null; confirmedDeposits: null; confirmedWithdrawals: null };
type Data = { available: boolean; trackingReady: boolean; page: number; pageSize: number; total: number; period: string; attributionWindowDays: number; window: { from: string | null; to: string; timezone: 'UTC'; includesCurrentPartialDay: boolean }; receiptMetrics: { available: boolean; syncedAt: string | null; coverageFrom: string | null; reason: string | null }; campaigns: CampaignRow[]; creators: Creator[]; kolOverview: { period: string; window: Data['window']; sources: Record<string, string | null>; kols: KolOverview[] } };
type ReferredUser = { wallet: string; code: string; linkLabel: string; firstClickAt: string; attributedAt: string; rewardsJoinedAt: string; reportedOrders: number; reportedFills: number; reportedVolume: number; verifiedReceiptFills: number | null; verifiedReceiptNotional: number | null; verifiedReceiptBuyFills: number | null; verifiedReceiptSellFills: number | null; verifiedReceiptBuyNotional: number | null; verifiedReceiptSellNotional: number | null; verifiedReceiptMakerFills: number | null; verifiedReceiptTakerFills: number | null; firstVerifiedFillAt: string | null; lastVerifiedFillAt: string | null; firstDepositAt: null; creditedDeposits: null; completedWithdrawals: null; accountCreatedAt: null };
type UsersData = { users: ReferredUser[]; page: number; pageSize: number; total: number; window: { from: string | null; to: string; timezone: 'UTC' }; receiptMetrics: { available: boolean; reason: string | null; coverageFrom?: string | null; syncedAt?: string | null }; source: { deposits: null; withdrawals: null; accountCreatedAt: null } };
type UserActivity = { available: boolean; receiptMetrics: { available: boolean; reason: string | null }; attribution: { wallet: string; creatorId: number; campaignId: number; linkId: number; referralCode: string; firstClickAt: string; attributedAt: string; rewardsJoinedAt: string }; reportedActivity: { id: number; at: string; type: string; market: string | null; side: string | null; notional: number | null; reason: string | null; source: string; identityKind: string }[]; verifiedExecutions: { earningId: string; tradeId: string; orderId: string; instrumentId: number; side: string; liquiditySide: 'maker' | 'taker' | 'unknown'; notional: number; feeAsset: string; builderFee: number; at: string; source: string }[] | null; fundingActivity: null };

const blank = { creatorId: '', creatorName: '', creatorSlug: '', campaignName: '', platform: 'x', linkCode: '', linkLabel: 'Main link', destinationPath: '/invite' };
const slug = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
const brandedCode = (s: string) => s.trim().replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
const errors: Record<string, string> = { slug_or_code_in_use: 'That KOL URL or code is already taken.', attribution_unavailable: 'Attribution signing is not configured on the server.', forbidden: 'This action needs an operator wallet.', invalid_destination: 'Use a PerpsX path such as /markets or /trade/6.', invalid_date_range: 'End time must be after start time.', reason_required: 'Enter an audit reason of at least five characters.', invalid_batch_size: 'Choose between 1 and 1,000 codes.', invalid_expiry: 'Expiry must be in the future and within 90 days.', link_code_immutable: 'Referral codes cannot be reassigned. Create a new link instead.', kol_analytics_temporarily_unavailable: 'KOL analytics are temporarily unavailable. Retry in a moment.' };

function onboardingUrl(code: string, linkCode: string | null, origin: string) {
  if (!linkCode) return `${origin}/invite?code=${encodeURIComponent(code)}`;
  return `${origin}/r/${encodeURIComponent(linkCode)}?invite=${encodeURIComponent(code)}`;
}

async function request(path: string, method = 'GET', body?: Record<string, unknown>) {
  const res = await fetch(path, { method, cache: 'no-store', credentials: 'same-origin', headers: body ? { 'content-type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(errors[String(data.error)] ?? String(data.error ?? `HTTP ${res.status}`).replace(/_/g, ' '));
  return data;
}

export function KolCampaignsPanel({ role }: { role: 'operator' | 'viewer' }) {
  const [data, setData] = useState<Data | null>(null);
  const [page, setPage] = useState(1);
  const [period, setPeriod] = useState('30d');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<CampaignRow | null>(null);
  const [form, setForm] = useState(blank);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const q = new URLSearchParams({ page: String(page), pageSize: '25', period, q: query });
      const next = await request(`/api/admin/kol-campaigns?${q}`) as Data;
      setData(next);
      setLoadError(null);
      setEditing((current) => current ? next.campaigns.find((row) => row.id === current.id) ?? null : null);
      return next;
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Could not load KOL campaigns';
      setLoadError(message);
      pushToast(message, 'error');
      return null;
    } finally { setLoading(false); }
  }, [page, period, query]);
  useEffect(() => { if (role === 'operator') void load(); }, [load, role]);

  const set = (patch: Partial<typeof form>) => setForm((current) => ({ ...current, ...patch }));
  const create = async () => {
    setBusy(true);
    try {
      await request('/api/admin/kol-campaigns', 'POST', {
        ...(form.creatorId ? { creatorId: Number(form.creatorId) } : { creatorName: form.creatorName, creatorSlug: form.creatorSlug }),
        campaignName: form.campaignName, platform: form.platform, linkCode: form.linkCode,
        linkLabel: form.linkLabel, destinationPath: form.destinationPath,
      });
      pushToast('KOL campaign created', 'success'); setCreateOpen(false); setForm(blank); await load();
    } catch (e) { pushToast(e instanceof Error ? e.message : 'Could not create campaign', 'error'); }
    finally { setBusy(false); }
  };

  const mutate = async (path: string, body: Record<string, unknown>, success: string) => {
    setBusy(true);
    try { await request(path, 'PATCH', body); pushToast(success, 'success'); await load(); }
    catch (e) { pushToast(e instanceof Error ? e.message : 'Update failed', 'error'); }
    finally { setBusy(false); }
  };

  if (role !== 'operator') return <Card><p className="text-sm text-text-muted">KOL campaign and referred-user analytics are limited to operator accounts.</p></Card>;
  if (!data && loading) return <Skeleton className="h-64 w-full" />;
  if (!data && loadError) return <div role="alert"><Card className="space-y-3"><p className="text-sm text-text-muted">{loadError}</p><Button size="sm" variant="ghost" onClick={() => void load()}>Retry</Button></Card></div>;
  if (!data) return <Card><p className="text-sm text-text-muted">KOL analytics are unavailable.</p></Card>;
  if (!data.available) return <Card><p className="text-sm text-text-muted">KOL attribution needs the database.</p></Card>;
  const operator = role === 'operator';
  const campaignRows = data.campaigns;

  return (
    <div className="space-y-4">
      <Card className="space-y-3 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><p className="font-medium">KOL campaigns</p><p className="mt-1 text-xs text-text-muted">Manage hundreds of creators, campaigns, custom referral IDs, and post-level links.</p></div>
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/admin/kols" className="inline-flex h-9 items-center rounded-[var(--radius-control)] border border-white/[0.09] px-3 text-xs text-text-muted transition-colors hover:border-white/20 hover:text-white">Open dedicated workspace</Link>
            <select aria-label="Attribution reporting period" value={period} onChange={(e) => { setPeriod(e.target.value); setPage(1); }} className="h-9 rounded-[var(--radius-control)] border border-white/[0.09] bg-black px-2 text-xs text-white focus-ring">
              <option value="7d">7 days</option><option value="30d">30 days</option><option value="90d">90 days</option><option value="all">All time</option>
            </select>
            <Button size="sm" disabled={!operator} onClick={() => { setForm(blank); setCreateOpen(true); }}><Plus aria-hidden="true" size={14} />New KOL campaign</Button>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 text-[11px] text-text-dim">
          <span>First-touch attribution · {data.attributionWindowDays}-day window</span><span>·</span>
          <span>Clicks include repeat visits and may include bots; no IP or device identifiers stored</span><span>·</span>
          <span>Rewards joins and beta admissions are tracked separately</span><span>·</span>
          <span>New authenticated PerpsX accounts are recorded from eligible signed first-touch links; no historical backfill and not Polymarket account creation</span><span>·</span>
          <span>Order activity is browser-reported; receipt metrics are builder-attributed only</span><span>·</span>
          <span>Windows use UTC calendar dates and include today so far</span>
        </div>
      </Card>
      {!data.trackingReady && <Card className="border-red/30 text-sm text-red">KOL link attribution is not active: the server needs a 32-character REWARDS_JWT_SECRET. Existing referral links are unaffected.</Card>}
      {!data.receiptMetrics.available && <Card className="border-amber-300/20 text-xs text-amber-100/80">Verified builder receipt metrics are unavailable: {data.receiptMetrics.reason ?? 'receipt collector or fingerprint mapping is not current'}</Card>}
      {data.receiptMetrics.available && data.receiptMetrics.coverageFrom && <Card className="border-amber-300/20 text-xs text-amber-100/80">Builder receipt coverage begins {new Date(data.receiptMetrics.coverageFrom).toLocaleString('en-GB', { timeZone: 'UTC' })} UTC. “All time” receipt totals mean receipts indexed since this date; they do not establish earlier PerpsX trading activity.</Card>}

      <Section title={`Campaigns · ${data.total.toLocaleString()}`} actions={<div className="flex items-center gap-2">
        <label className="relative"><Search aria-hidden="true" size={13} className="absolute left-2 top-2.5 text-text-dim" /><input aria-label="Search KOL campaigns" value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { setQuery(search.trim()); setPage(1); } }} placeholder="Search KOL or campaign" className="h-8 w-44 rounded-[var(--radius-control)] border border-white/[0.09] bg-black pl-7 pr-2 text-xs text-white focus-ring" /></label>
        <Button size="sm" variant="ghost" onClick={() => { setQuery(search.trim()); setPage(1); }}>Search</Button>
        {campaignRows.length > 0 && <Button size="sm" variant="ghost" onClick={() => downloadCsv(`perpsx-kol-links-${period}.csv`, ['creator', 'creator_id', 'campaign', 'campaign_id', 'campaign_platform', 'link_label', 'link_id', 'referral_code', 'link_platform', 'click_requests', 'rewards_signups', 'perpsx_authenticated_accounts', 'authenticated_accounts_source', 'authenticated_accounts_status', 'beta_admissions', 'beta_admissions_source', 'beta_admissions_coverage', 'browser_reported_order_wallets', 'browser_reported_fills', 'browser_reported_volume_unverified', 'polymarket_builder_receipt_fills', 'polymarket_builder_receipt_notional', 'reported_activity_source', 'reported_activity_status', 'builder_receipt_source', 'builder_receipt_status', 'builder_receipt_coverage_from_utc', 'window_timezone', 'window_start_utc', 'window_end_utc'], campaignRows.flatMap((c) => c.links.map((l) => [c.creatorName, c.creatorId, c.name, c.id, c.platform, l.label, l.id, l.code, l.platform, l.clicks, l.signups, l.authenticatedAccounts, 'kol_registrations', 'first_party PerpsX authenticated account; recorded after rollout; not Polymarket account creation', l.betaAdmissions, 'beta_redemptions + kol_registrations.beta_admitted_at', 'backup-code admissions plus newly recorded KOL-link grants since migration rollout; no historical link-admission backfill', l.orderWallets, l.reportedFills, l.reportedVolume, data.receiptMetrics.available ? l.attributedReceiptFills : '', data.receiptMetrics.available ? l.attributedReceiptVolume : '', 'activity_events:browser_reported', 'unverified', data.receiptMetrics.available ? 'perps_builder_earnings' : '', data.receiptMetrics.available ? 'Polymarket builder-attributed receipts only' : 'unavailable', data.receiptMetrics.coverageFrom ?? '', 'UTC', data.window.from ?? '', data.window.to])))}><Download aria-hidden="true" size={13} />Link CSV</Button>}
      </div>}>
        {campaignRows.length === 0 ? <p className="px-4 py-8 text-center text-sm text-text-muted">No KOL campaigns match this search.</p> : (
          <div className="data-table-scroll">
            <table className="data-table w-full min-w-[1080px] text-xs">
              <thead className="text-text-muted"><tr className="border-b border-border">{['KOL / campaign', 'Links', 'Click requests', 'Rewards joins', 'PerpsX accounts', 'Beta admissions*', 'Reported order wallets', 'Reported fills', 'Reported volume', 'Receipt fills', 'Receipt notional'].map((h, i) => <th key={h} scope="col" className={`px-3 py-2 font-medium ${i > 1 ? 'text-right' : 'text-left'}`}>{h}</th>)}</tr></thead>
              <tbody>{campaignRows.map((c) => (
                <tr key={c.id} className="cursor-pointer border-b border-border/60 hover:bg-white/[0.03]" onClick={() => setEditing(c)}>
                  <td className="px-3 py-3"><span className="font-medium">{c.creatorName}</span><span className="block text-text-dim">KOL ID: {c.creatorSlug} · {c.name} · {c.platform} · {c.status}</span></td>
                  <td className="px-3 py-3 text-left font-data tabular-nums">{c.links.length}</td>
                  <td className="px-3 py-3 text-right font-data tabular-nums">{c.clicks.toLocaleString()}</td>
                  <td className="px-3 py-3 text-right font-data tabular-nums">{c.signups.toLocaleString()}</td>
                  <td className="px-3 py-3 text-right font-data tabular-nums">{c.authenticatedAccounts.toLocaleString()}</td>
                  <td className="px-3 py-3 text-right font-data tabular-nums">{c.betaAdmissions.toLocaleString()}</td>
                  <td className="px-3 py-3 text-right font-data tabular-nums">{c.orderWallets.toLocaleString()}</td>
                  <td className="px-3 py-3 text-right font-data tabular-nums">{c.reportedFills.toLocaleString()}</td>
                  <td className="px-3 py-3 text-right font-data tabular-nums">{fmtUsd(c.reportedVolume)}</td>
                  <td className="px-3 py-3 text-right font-data tabular-nums">{c.attributedReceiptFills == null ? '—' : c.attributedReceiptFills.toLocaleString()}</td>
                  <td className="px-3 py-3 text-right font-data tabular-nums">{c.attributedReceiptVolume == null ? '—' : fmtUsd(c.attributedReceiptVolume)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
        <div className="flex items-center justify-between border-t border-border px-4 py-2 text-xs text-text-muted">
          <span>Page {data.page} of {Math.max(1, Math.ceil(data.total / data.pageSize))}</span>
          <div className="flex gap-2"><Button size="sm" variant="ghost" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button><Button size="sm" variant="ghost" disabled={page >= Math.ceil(data.total / data.pageSize)} onClick={() => setPage((p) => p + 1)}>Next</Button></div>
        </div>
        <p className="border-t border-border px-4 py-2 text-[11px] text-text-dim">*Unique users admitted through backup-code redemption or newly recorded KOL-link access grants. Link-admission history before the tracking rollout is unavailable; no historical backfill was performed.</p>
      </Section>

      <Section title={`KOL overview · ${data.kolOverview.kols.length}`} actions={<Button size="sm" variant="ghost" onClick={() => downloadCsv(`perpsx-kol-overview-${period}.csv`, ['kol_id', 'kol_name', 'slug', 'status', 'campaigns', 'codes', 'rewards_joined_wallets', 'perpsx_authenticated_accounts', 'authenticated_accounts_source', 'authenticated_accounts_status', 'click_requests', 'beta_admissions', 'beta_admissions_source', 'beta_admissions_coverage', 'browser_reported_orders', 'browser_reported_fills', 'browser_reported_volume_unverified', 'builder_receipt_traders', 'builder_receipt_fills', 'builder_receipt_notional', 'depositors', 'confirmed_deposits', 'confirmed_withdrawals', 'reported_activity_source', 'reported_activity_status', 'builder_receipt_source', 'builder_receipt_status', 'builder_receipt_coverage_from_utc', 'deposits_status', 'withdrawals_status', 'window_timezone', 'window_start_utc', 'window_end_utc'], data.kolOverview.kols.map((kol) => [kol.id, kol.name, kol.slug, kol.status, kol.campaigns, kol.codes, kol.referredUsers, kol.authenticatedAccounts, 'kol_registrations', 'first_party PerpsX authenticated account; recorded after rollout; not Polymarket account creation', kol.clickRequests, kol.betaAdmissions, 'beta_redemptions + kol_registrations.beta_admitted_at', 'backup-code admissions plus newly recorded KOL-link grants since migration rollout; no historical link-admission backfill', kol.reportedOrders, kol.reportedFills, kol.reportedVolume, kol.verifiedTraders, kol.verifiedFills, kol.verifiedVolume, 'unavailable', 'unavailable', 'unavailable', 'activity_events:browser_reported', 'unverified', data.receiptMetrics.available ? 'perps_builder_earnings' : '', data.receiptMetrics.available ? 'Polymarket builder-attributed receipts only' : 'unavailable', data.receiptMetrics.coverageFrom ?? '', 'unavailable: no supported campaign-linked settlement source', 'unavailable: no supported campaign-linked settlement source', 'UTC', data.window.from ?? '', data.window.to]))}><Download aria-hidden="true" size={13} />KOL CSV</Button>}>
        {data.kolOverview.kols.length === 0 ? <p className="px-4 py-6 text-center text-sm text-text-muted">No KOL records.</p> : <div className="data-table-scroll">
          <table className="data-table w-full min-w-[1120px] text-xs">
            <thead className="text-text-muted"><tr className="border-b border-border">{['KOL', 'Campaigns', 'Codes', 'Rewards joins', 'PerpsX accounts', 'Clicks', 'Beta', 'Receipt traders', 'Receipt fills', 'Receipt notional', 'Depositors'].map((h, i) => <th key={h} scope="col" className={`px-3 py-2 font-medium ${i > 0 ? 'text-right' : 'text-left'}`}>{h}</th>)}</tr></thead>
            <tbody>{data.kolOverview.kols.map((kol) => <tr key={kol.id} className="border-b border-border/60 hover:bg-white/[0.03]">
              <td className="px-3 py-2"><span className="font-medium">{kol.name}</span><span className="block text-[10px] text-text-dim">{kol.slug} · {kol.status}</span></td>
              <td className="px-3 py-2 text-right tabular-nums">{kol.campaigns}</td><td className="px-3 py-2 text-right tabular-nums">{kol.codes}</td>
              <td className="px-3 py-2 text-right tabular-nums">{kol.referredUsers.toLocaleString()}</td>
              <td className="px-3 py-2 text-right tabular-nums">{kol.authenticatedAccounts.toLocaleString()}</td>
              <td className="px-3 py-2 text-right tabular-nums">{kol.clickRequests.toLocaleString()}</td>
              <td className="px-3 py-2 text-right tabular-nums">{kol.betaAdmissions.toLocaleString()}</td>
              <td className="px-3 py-2 text-right tabular-nums">{kol.verifiedTraders == null ? '—' : kol.verifiedTraders.toLocaleString()}</td>
              <td className="px-3 py-2 text-right tabular-nums">{kol.verifiedFills == null ? '—' : kol.verifiedFills.toLocaleString()}</td>
              <td className="px-3 py-2 text-right tabular-nums">{kol.verifiedVolume == null ? '—' : fmtUsd(kol.verifiedVolume)}</td>
              <td className="px-3 py-2 text-right text-text-dim">Unavailable</td>
            </tr>)}</tbody>
          </table>
        </div>}
        <p className="border-t border-border px-4 py-2 text-[11px] text-text-dim">Unique referred users are deduplicated across each KOL’s campaigns. Receipt totals include only Polymarket builder-attributed receipts; depositor and confirmed funding totals are unavailable from an account-wide verified source.</p>
      </Section>

      {createOpen && <Dialog open onClose={() => setCreateOpen(false)} title="Create KOL campaign" size="xl">
        <div className="space-y-3">
          <label className="block text-xs text-text-muted">Creator
            <select value={form.creatorId} onChange={(e) => set({ creatorId: e.target.value })} className="mt-1 h-9 w-full rounded-[var(--radius-control)] border border-white/[0.09] bg-black px-2 text-sm text-white focus-ring">
              <option value="">Create a new KOL</option>{data.creators.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.slug} · {c.status}</option>)}
            </select>
          </label>
          {!form.creatorId && <div className="grid gap-3 sm:grid-cols-2"><Input label="KOL name" value={form.creatorName} onChange={(e) => set({ creatorName: e.target.value })} maxLength={100} placeholder="Creator name" /><Input label="KOL internal ID" value={form.creatorSlug} onChange={(e) => set({ creatorSlug: slug(e.target.value) })} maxLength={40} placeholder="creator-name" /></div>}
          <div className="grid gap-3 sm:grid-cols-2"><Input label="Campaign name" value={form.campaignName} onChange={(e) => set({ campaignName: e.target.value })} maxLength={100} placeholder="Beta announcement" /><Input label="Platform" value={form.platform} onChange={(e) => set({ platform: e.target.value })} maxLength={40} placeholder="x, telegram, youtube" /></div>
          <div className="grid gap-3 sm:grid-cols-2"><Input label="Custom referral ID / short-link code" value={form.linkCode} onChange={(e) => set({ linkCode: brandedCode(e.target.value) })} maxLength={40} placeholder="HeyZing" /><Input label="Link label (post or placement)" value={form.linkLabel} onChange={(e) => set({ linkLabel: e.target.value })} maxLength={80} placeholder="Pinned X post" /></div>
          <Input label="PerpsX destination path" value={form.destinationPath} onChange={(e) => set({ destinationPath: e.target.value })} maxLength={300} placeholder="/markets" />
          <p className="text-[11px] text-text-dim">The branded URL will be /ref/{form.linkCode || 'your-code'}. Create a separate link ID for each post or channel.</p>
          <div className="flex justify-end gap-2 border-t border-border pt-3"><Button size="sm" variant="ghost" onClick={() => setCreateOpen(false)}>Cancel</Button><Button size="sm" loading={busy} disabled={!operator || !form.campaignName || !form.platform || !form.linkLabel || !form.linkCode || (!form.creatorId && (!form.creatorName || !form.creatorSlug))} onClick={() => void create()}>Create campaign</Button></div>
        </div>
      </Dialog>}

      {editing && <CampaignDetail campaign={editing} period={period} operator={operator} busy={busy} onClose={() => setEditing(null)} onMutate={mutate} onChanged={load} />}
    </div>
  );
}

function CampaignDetail({ campaign, period, operator, busy, onClose, onMutate, onChanged }: { campaign: CampaignRow; period: string; operator: boolean; busy: boolean; onClose: () => void; onMutate: (path: string, body: Record<string, unknown>, success: string) => Promise<void>; onChanged: () => Promise<unknown> }) {
  const [name, setName] = useState(campaign.name);
  const [platform, setPlatform] = useState(campaign.platform);
  const [status, setStatus] = useState(campaign.status);
  const [creatorName, setCreatorName] = useState(campaign.creatorName);
  const [newLink, setNewLink] = useState({ code: '', label: '', platform: campaign.platform, destinationPath: '/invite' });
  const [adding, setAdding] = useState(false);
  const [batches, setBatches] = useState<InviteBatch[]>([]);
  const [batchCount, setBatchCount] = useState('100');
  const [batchMode, setBatchMode] = useState<'shared' | 'single_use'>('shared');
  const [batchLinkId, setBatchLinkId] = useState(() => String(campaign.links.find((link) => link.active)?.id ?? ''));
  const [batchExpiry, setBatchExpiry] = useState('');
  const [batchReason, setBatchReason] = useState('KOL onboarding cohort');
  const [batchBusy, setBatchBusy] = useState(false);
  const [generated, setGenerated] = useState<{ batchId: number; mode: 'shared' | 'single_use'; maxRedemptions: number; codes: string[]; linkCode: string | null } | null>(null);
  const [users, setUsers] = useState<UsersData | null>(null);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [userSearch, setUserSearch] = useState('');
  const [userQuery, setUserQuery] = useState('');
  const [userPage, setUserPage] = useState(1);
  const [activityUser, setActivityUser] = useState<ReferredUser | null>(null);
  const [activity, setActivity] = useState<UserActivity | null>(null);
  const [activityBusy, setActivityBusy] = useState(false);
  const [activityError, setActivityError] = useState<string | null>(null);
  const appOrigin = typeof window === 'undefined' ? '' : window.location.origin;
  useEffect(() => { void request(`/api/admin/kol-campaigns/${campaign.id}/invites`).then((r) => setBatches(r.batches ?? [])).catch(() => setBatches([])); }, [campaign.id]);
  useEffect(() => {
    if (!operator) return;
    let current = true;
    void request(`/api/admin/kol-campaigns/${campaign.id}/users?period=${encodeURIComponent(period)}&page=${userPage}&pageSize=50&q=${encodeURIComponent(userQuery)}`)
      .then((result) => { if (current) { setUsers(result as UsersData); setUsersError(null); } })
      .catch((error) => { if (current) setUsersError(error instanceof Error ? error.message : 'Could not load referred users.'); });
    return () => { current = false; };
  }, [campaign.id, operator, period, userPage, userQuery]);
  const toggleLink = async (link: LinkRow) => onMutate(`/api/admin/kol-links/${link.id}`, { label: link.label, code: link.code, platform: link.platform, destinationPath: link.destinationPath, active: !link.active }, link.active ? 'Link paused' : 'Link enabled');
  const toggleCreator = async () => onMutate(`/api/admin/kols/${campaign.creatorId}`, { name: creatorName, status: campaign.creatorStatus === 'active' ? 'paused' : 'active' }, campaign.creatorStatus === 'active' ? 'KOL paused' : 'KOL enabled');
  const saveCampaign = async () => onMutate(`/api/admin/kol-campaigns/${campaign.id}`, { name, platform, status, startsAt: campaign.startsAt, endsAt: campaign.endsAt }, 'Campaign updated');
  const addLink = async () => {
    setAdding(true);
    try {
      await request(`/api/admin/kol-campaigns/${campaign.id}/links`, 'POST', newLink);
      pushToast('Tracking link added', 'success'); setNewLink({ code: '', label: '', platform: campaign.platform, destinationPath: '/invite' }); await onChanged(); onClose();
    } catch (e) { pushToast(e instanceof Error ? e.message : 'Could not add link', 'error'); }
    finally { setAdding(false); }
  };
  const copy = async (url: string) => { try { await navigator.clipboard.writeText(url); pushToast('Link copied', 'success'); } catch { pushToast(url, 'info'); } };
  const createBatch = async () => {
    const selectedLink = batchLinkId ? campaign.links.find((link) => String(link.id) === batchLinkId && link.active) : null;
    if (!selectedLink) { pushToast('Choose an active KOL tracking link so admissions are attributed to this campaign.', 'error'); return; }
    setBatchBusy(true);
    try {
      const result = await request(`/api/admin/kol-campaigns/${campaign.id}/invites`, 'POST', {
        mode: batchMode, count: Number(batchCount), linkId: Number(batchLinkId), expiresAt: batchExpiry ? new Date(batchExpiry).toISOString() : null, reason: batchReason,
      }) as { batchId: number; mode: 'shared' | 'single_use'; maxRedemptions: number; codes: string[] };
      setGenerated({ ...result, linkCode: selectedLink?.code ?? null });
      setBatches((await request(`/api/admin/kol-campaigns/${campaign.id}/invites`)).batches ?? []);
      await onChanged(); pushToast(result.mode === 'shared' ? 'Shareable KOL onboarding link created.' : 'Single-use onboarding links created.', 'success');
    } catch (e) { pushToast(e instanceof Error ? e.message : 'Could not create beta invite batch', 'error'); }
    finally { setBatchBusy(false); }
  };
  const disableBatch = async (batch: InviteBatch) => {
    const reason = window.prompt('Reason for disabling remaining invites (at least 5 characters)');
    if (!reason || reason.trim().length < 5) return;
    setBatchBusy(true);
    try {
      await request(`/api/admin/kol-campaigns/${campaign.id}/invites`, 'PATCH', { batchId: batch.id, reason });
      setBatches((await request(`/api/admin/kol-campaigns/${campaign.id}/invites`)).batches ?? []);
      pushToast('Remaining admissions disabled. Existing beta access remains active.', 'success');
    } catch (e) { pushToast(e instanceof Error ? e.message : 'Could not disable batch', 'error'); }
    finally { setBatchBusy(false); }
  };
  const showActivity = async (user: ReferredUser) => {
    setActivityUser(user); setActivity(null); setActivityError(null); setActivityBusy(true);
    try {
      const result = await request(`/api/admin/kol-campaigns/${campaign.id}/users/${encodeURIComponent(user.wallet)}/activity?period=${encodeURIComponent(period)}`) as UserActivity;
      setActivity(result);
    } catch (error) { setActivityError(error instanceof Error ? error.message : 'Could not load user activity.'); }
    finally { setActivityBusy(false); }
  };
  const exportUsers = () => {
    if (!users) return;
    downloadCsv(`perpsx-kol-${campaign.id}-users-${period}.csv`,
      ['wallet_operator_only', 'referral_code', 'link_label', 'first_click_utc', 'attributed_utc', 'rewards_joined_utc', 'browser_reported_orders', 'browser_reported_fills', 'browser_reported_volume_unverified', 'builder_receipt_fills', 'builder_buy_receipts', 'builder_sell_receipts', 'builder_maker_receipts', 'builder_taker_receipts', 'builder_receipt_notional', 'builder_buy_notional', 'builder_sell_notional', 'first_builder_receipt_utc', 'last_builder_receipt_utc', 'confirmed_deposits', 'completed_withdrawals', 'reported_activity_source', 'reported_activity_status', 'builder_receipt_source', 'builder_receipt_status', 'builder_receipt_coverage_from_utc', 'deposits_status', 'withdrawals_status', 'authenticated_accounts_status', 'window_timezone', 'window_start_utc', 'window_end_utc'],
      users.users.map((user) => [user.wallet, user.code, user.linkLabel, user.firstClickAt, user.attributedAt, user.rewardsJoinedAt, user.reportedOrders, user.reportedFills, user.reportedVolume, users.receiptMetrics.available ? user.verifiedReceiptFills : '', users.receiptMetrics.available ? user.verifiedReceiptBuyFills : '', users.receiptMetrics.available ? user.verifiedReceiptSellFills : '', users.receiptMetrics.available ? user.verifiedReceiptMakerFills : '', users.receiptMetrics.available ? user.verifiedReceiptTakerFills : '', users.receiptMetrics.available ? user.verifiedReceiptNotional : '', users.receiptMetrics.available ? user.verifiedReceiptBuyNotional : '', users.receiptMetrics.available ? user.verifiedReceiptSellNotional : '', user.firstVerifiedFillAt ?? '', user.lastVerifiedFillAt ?? '', 'unavailable', 'unavailable', 'activity_events:browser_reported', 'unverified', users.receiptMetrics.available ? 'perps_builder_earnings' : '', users.receiptMetrics.available ? 'Polymarket builder-attributed receipts only' : 'unavailable', users.receiptMetrics.coverageFrom ?? '', 'unavailable: no supported referred-account settlement source', 'unavailable: no supported referred-account settlement source', 'unavailable: no user-level authenticated-account metric in this export', 'UTC', users.window?.from ?? '', users.window?.to ?? '']));
  };

  return <Dialog open onClose={onClose} title={`${campaign.creatorName} · ${campaign.name}`} size="xl">
    <div className="space-y-4 text-sm">
      <div className="grid gap-3 sm:grid-cols-2"><Input label="KOL name" value={creatorName} onChange={(e) => setCreatorName(e.target.value)} maxLength={100} /><div className="flex items-end gap-2"><Button size="sm" variant="secondary" disabled={!operator || creatorName === campaign.creatorName} onClick={() => void onMutate(`/api/admin/kols/${campaign.creatorId}`, { name: creatorName, status: campaign.creatorStatus }, 'KOL updated')}>Save KOL</Button><Button size="sm" variant="ghost" disabled={!operator || busy} onClick={() => void toggleCreator()}>{campaign.creatorStatus === 'active' ? <><Pause size={13} />Pause KOL</> : <><Play size={13} />Resume KOL</>}</Button></div></div>
      <div className="grid gap-3 sm:grid-cols-3"><Input label="Campaign" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} /><Input label="Platform" value={platform} onChange={(e) => setPlatform(e.target.value)} maxLength={40} /><label className="block text-xs text-text-muted">Status<select value={status} onChange={(e) => setStatus(e.target.value)} className="mt-1 h-9 w-full rounded-[var(--radius-control)] border border-white/[0.09] bg-black px-2 text-sm text-white focus-ring"><option value="active">Active</option><option value="paused">Paused</option><option value="ended">Ended</option></select></label></div>
      <Button size="sm" variant="secondary" disabled={!operator || busy || (name === campaign.name && platform === campaign.platform && status === campaign.status)} onClick={() => void saveCampaign()}>Save campaign</Button>
      {operator && <Section title="Attributed users · operator only">
        <div className="space-y-3 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-text-muted">{users ? `${users.total.toLocaleString()} attributed Rewards users · page ${users.page}` : 'Attribution and activity source labels are retained in the export.'}</p><div className="flex gap-2"><Input aria-label="Search referred users" label="" value={userSearch} onChange={(event) => setUserSearch(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { setUserQuery(userSearch.trim()); setUserPage(1); } }} placeholder="Search wallet or code" /><Button size="sm" variant="ghost" onClick={() => { setUserQuery(userSearch.trim()); setUserPage(1); }}>Search</Button><Button size="sm" variant="ghost" disabled={!users || users.users.length === 0} onClick={exportUsers}><Download size={12} />Export page CSV</Button></div></div>
          {usersError && <p role="status" className="text-xs text-amber-100">User analytics unavailable: {usersError}</p>}
          {!users && !usersError && <p className="text-xs text-text-muted">Loading attributed users…</p>}
          {users?.receiptMetrics.available === false && <p className="text-xs text-amber-100">Verified receipt data unavailable: {users.receiptMetrics.reason}. Receipt values are shown as unavailable.</p>}
          {users?.users.length === 0 && <p className="text-xs text-text-muted">No Rewards users are attributed to this campaign in the selected period.</p>}
          {users && users.users.length > 0 && <div className="data-table-scroll max-h-72 rounded-lg border border-border">
            <table className="data-table min-w-[1480px] w-full text-[11px]">
              <thead className="sticky top-0 bg-surface-2 text-text-muted"><tr>{['Wallet', 'Referral', 'Attributed (UTC)', 'Rewards join (UTC)', 'Reported orders', 'Reported fills', 'Reported volume', 'Receipts', 'Buy / sell receipts', 'Buy / sell notional', 'Maker / taker receipts', 'Receipt notional', 'First / last receipt', 'Audit'].map((heading) => <th key={heading} scope="col" className="px-2 py-2 text-left font-medium">{heading}</th>)}</tr></thead>
              <tbody>{users.users.map((user) => <tr key={`${user.wallet}-${user.code}`} className="border-t border-border/60">
                <td className="px-2 py-2 font-mono">{user.wallet.slice(0, 8)}…{user.wallet.slice(-6)}</td>
                <td className="px-2 py-2">{user.code}</td>
                <td className="px-2 py-2">{new Date(user.attributedAt).toLocaleString('en-GB', { timeZone: 'UTC' })}</td>
                <td className="px-2 py-2">{new Date(user.rewardsJoinedAt).toLocaleString('en-GB', { timeZone: 'UTC' })}</td>
                <td className="px-2 py-2">{user.reportedOrders.toLocaleString()}</td>
                <td className="px-2 py-2">{user.reportedFills.toLocaleString()}</td>
                <td className="px-2 py-2">{fmtUsd(user.reportedVolume)}</td>
                <td className="px-2 py-2">{user.verifiedReceiptFills == null ? '—' : user.verifiedReceiptFills.toLocaleString()}</td>
                <td className="px-2 py-2">{user.verifiedReceiptBuyFills == null || user.verifiedReceiptSellFills == null ? '—' : `${user.verifiedReceiptBuyFills} / ${user.verifiedReceiptSellFills}`}</td>
                <td className="px-2 py-2">{user.verifiedReceiptBuyNotional == null || user.verifiedReceiptSellNotional == null ? '—' : `${fmtUsd(user.verifiedReceiptBuyNotional)} / ${fmtUsd(user.verifiedReceiptSellNotional)}`}</td>
                <td className="px-2 py-2">{user.verifiedReceiptMakerFills == null || user.verifiedReceiptTakerFills == null ? '—' : `${user.verifiedReceiptMakerFills} / ${user.verifiedReceiptTakerFills}`}</td>
                <td className="px-2 py-2">{user.verifiedReceiptNotional == null ? '—' : fmtUsd(user.verifiedReceiptNotional)}</td>
                <td className="px-2 py-2">{user.firstVerifiedFillAt ? `${new Date(user.firstVerifiedFillAt).toLocaleDateString('en-GB', { timeZone: 'UTC' })} – ${new Date(user.lastVerifiedFillAt!).toLocaleDateString('en-GB', { timeZone: 'UTC' })} UTC` : '—'}</td>
                <td className="px-2 py-2"><Button size="sm" variant="ghost" onClick={() => void showActivity(user)}>Activity</Button></td>
              </tr>)}</tbody>
            </table>
          </div>}
          {users && <div className="flex items-center justify-between text-xs"><span className="text-text-dim">Showing {users.users.length} of {users.total.toLocaleString()} matching users. Export includes this page.</span><div className="flex gap-2"><Button size="sm" variant="ghost" disabled={users.page <= 1} onClick={() => setUserPage((page) => Math.max(1, page - 1))}>Previous</Button><Button size="sm" variant="ghost" disabled={users.page * users.pageSize >= users.total} onClick={() => setUserPage((page) => page + 1)}>Next</Button></div></div>}
          <p className="text-[11px] text-text-dim">Attribution rows are first-touch and immutable. Account creation, credited deposits, and completed withdrawals are unavailable from verified sources in this report; they are not treated as zero. Browser activity is not execution evidence. Results are paginated; search by wallet or referral code.</p>
        </div>
      </Section>}
      <Section title="Beta access and backup codes">
        <div className="space-y-3 p-3">
          <div className="rounded-lg border border-lime-300/15 bg-lime-300/[0.035] p-3"><p className="text-sm font-medium text-white">Share the KOL link as the primary invite</p><p className="mt-1 text-xs leading-relaxed text-text-muted">An active KOL link records campaign attribution and eligible new accounts receive beta access after signing in in the same browser. Backup beta codes are optional recovery if the link cannot be used. Limits below apply only to those codes; they do not cap admissions through the KOL link.</p></div>
          {operator && <><div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
            <label className="block text-xs text-text-muted">Backup code format<select aria-label="Backup code format" value={batchMode} onChange={(e) => setBatchMode(e.target.value as 'shared' | 'single_use')} className="mt-1 h-9 w-full rounded-[var(--radius-control)] border border-white/[0.09] bg-black px-2 text-sm text-white focus-ring"><option value="shared">Shared backup code</option><option value="single_use">Individual backup codes</option></select></label>
            <Input label={batchMode === 'shared' ? 'Code redemption limit (1–1,000)' : 'Backup codes to create (1–1,000)'} type="number" min="1" max="1000" value={batchCount} onChange={(e) => setBatchCount(e.target.value)} />
            <label className="block text-xs text-text-muted">KOL tracking link<select aria-label="KOL tracking link" value={batchLinkId} onChange={(e) => setBatchLinkId(e.target.value)} className="mt-1 h-9 w-full rounded-[var(--radius-control)] border border-white/[0.09] bg-black px-2 text-sm text-white focus-ring"><option value="">Select an active link</option>{campaign.links.filter((link) => link.active).map((link) => <option key={link.id} value={link.id}>{link.label} · {link.code}</option>)}</select></label>
            <Input label="Expiry (optional)" type="datetime-local" value={batchExpiry} onChange={(e) => setBatchExpiry(e.target.value)} />
            <Input label="Audit reason" value={batchReason} onChange={(e) => setBatchReason(e.target.value)} maxLength={500} placeholder="KOL onboarding cohort" />
          </div><Button size="sm" loading={batchBusy} disabled={!operator || !batchLinkId || !campaign.links.some((link) => link.active && String(link.id) === batchLinkId) || !Number.isInteger(Number(batchCount)) || Number(batchCount) < 1 || Number(batchCount) > 1000 || batchReason.trim().length < 5} onClick={() => void createBatch()}><Plus size={13} />{batchMode === 'shared' ? 'Create shared backup code' : 'Generate individual backup codes'}</Button></>}
          {generated && <div className="space-y-2 rounded-xl border border-lime-300/20 bg-lime-300/[0.04] p-3"><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs font-medium">{generated.mode === 'shared' ? `Shared backup code · up to ${generated.maxRedemptions} redemptions` : `Backup code batch #${generated.batchId} · ${generated.codes.length} codes`} · copy now</p><Button size="sm" variant="secondary" onClick={() => downloadCsv(`perpsx-kol-beta-batch-${generated.batchId}.csv`, ['campaign', 'tracking_link', 'code', 'invite_url'], generated.codes.map((code) => [campaign.name, generated.linkCode ?? '', code, onboardingUrl(code, generated.linkCode, appOrigin)]))}><Download size={13} />Download CSV</Button></div>
            {generated.codes.map((code, index) => <div key={code} className="flex flex-wrap items-center justify-between gap-2 text-xs"><span className="font-mono text-lime-100">{generated.mode === 'shared' ? 'KOL share link' : `Invite ${index + 1}`} · code shown once</span><Button size="sm" variant="ghost" onClick={() => void copy(onboardingUrl(code, generated.linkCode, appOrigin))}><Copy size={12} />Copy onboarding URL</Button></div>)}
            <p className="text-[11px] text-text-muted">Use this only as a fallback if the KOL link cannot be used. It records the KOL attribution, carries the backup code through sign-in, and pre-fills it for redemption. Each code is shown once and stored as a hash; download or copy it now.</p>
          </div>}
          <div className="divide-y divide-border rounded-lg border border-border">{batches.length === 0 ? <p className="p-3 text-xs text-text-dim">No backup beta code batches yet.</p> : batches.map((batch) => <div key={batch.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"><span>Backup batch #{batch.id} · {batch.mode === 'shared' ? 'shared code' : `${batch.codeCount} individual codes`} · {batch.redeemed}/{batch.maxRedemptions} redemptions · {batch.available} available{batch.expiresAt ? ` · expires ${new Date(batch.expiresAt).toLocaleDateString()}` : ''}</span><Button size="sm" variant="ghost" disabled={!operator || batchBusy || batch.available === 0} onClick={() => void disableBatch(batch)}>Disable remaining</Button></div>)}</div>
          <p className="text-[11px] text-text-dim">Beta admissions attributed to this campaign: {campaign.betaAdmissions.toLocaleString()} unique users from backup-code redemptions and newly recorded KOL-link grants. Link-admission history before the tracking rollout is unavailable; no historical backfill was performed. Backup-code limits apply only to those codes. Codes are stored as hashes and cannot be retrieved after this screen closes.</p>
        </div>
      </Section>
      <Section title={`KOL tracking links (${campaign.links.length})`}>
        {campaign.links.map((link) => {
          const url = `${appOrigin}/ref/${link.displayCode ?? link.code}`;
          return <div key={link.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 px-3 py-2 last:border-0">
            <div className="min-w-0"><p className="font-medium">{link.label} <span className="ml-1 text-[10px] text-text-dim">ID {link.id} · {link.platform} · {link.active ? 'active' : 'paused'}</span></p><a href={url} target="_blank" rel="noreferrer" className="break-all font-data text-[11px] text-text-muted underline-offset-2 hover:underline">{url}<ExternalLink aria-hidden="true" size={10} className="ml-1 inline" /></a><p className="text-[10px] text-text-dim">Active KOL links track this campaign; eligible new accounts receive beta access after same-browser sign-in. Backup-code limits do not apply to link admissions. Destination {link.destinationPath} · {link.clicks.toLocaleString()} click requests · {link.signups} Rewards joins · {link.authenticatedAccounts} authenticated PerpsX accounts (since rollout) · {link.betaAdmissions} beta admissions · {link.orderWallets} wallets with browser-reported orders · {link.reportedFills} browser-reported fills · {fmtUsd(link.reportedVolume)} reported volume · {link.attributedReceiptFills == null ? '—' : link.attributedReceiptFills} builder receipts / {link.attributedReceiptVolume == null ? '—' : fmtUsd(link.attributedReceiptVolume)} notional · buy/sell receipts {link.attributedReceiptBuyFills ?? '—'}/{link.attributedReceiptSellFills ?? '—'} · maker/taker {link.attributedReceiptMakerFills ?? '—'}/{link.attributedReceiptTakerFills ?? '—'}</p></div>
            <div className="flex flex-wrap gap-1"><Button size="sm" variant="secondary" onClick={() => void copy(url)}><Copy aria-hidden="true" size={13} />Copy KOL link</Button><Button size="sm" variant="ghost" onClick={() => void copy(`${appOrigin}/?ref=${encodeURIComponent(link.displayCode ?? link.code)}`)}>Copy query link</Button><Button size="sm" variant="ghost" disabled={!operator || busy} onClick={() => void toggleLink(link)}>{link.active ? <><Pause aria-hidden="true" size={12} />Pause</> : <><Play aria-hidden="true" size={12} />Enable</>}</Button></div>
          </div>;
        })}
        <div className="grid gap-2 border-t border-border p-3 sm:grid-cols-[1fr_1fr_0.7fr_1fr_auto]"><Input label="KOL tracking slug" value={newLink.code} onChange={(e) => setNewLink((v) => ({ ...v, code: brandedCode(e.target.value) }))} maxLength={40} placeholder="HeyZingTelegram" /><Input label="Placement label" value={newLink.label} onChange={(e) => setNewLink((v) => ({ ...v, label: e.target.value }))} maxLength={80} placeholder="Telegram bio" /><Input label="Platform" value={newLink.platform} onChange={(e) => setNewLink((v) => ({ ...v, platform: e.target.value.toLowerCase() }))} maxLength={40} placeholder="telegram" /><Input label="Destination" value={newLink.destinationPath} onChange={(e) => setNewLink((v) => ({ ...v, destinationPath: e.target.value }))} maxLength={300} /><Button size="sm" className="self-end" loading={adding} disabled={!operator || !newLink.code || !newLink.label || !newLink.platform} onClick={() => void addLink()}><Plus aria-hidden="true" size={13} />Add link</Button></div>
      </Section>
      <div className="rounded-lg border border-amber-300/20 bg-amber-300/[0.04] p-3 text-xs text-amber-100/80">
        <p className="font-medium">Metric definitions</p>
        <p className="mt-1">{campaign.signups} first-touch Rewards joins; {campaign.authenticatedAccounts} authenticated PerpsX accounts recorded since rollout (not Polymarket account creations; no historical backfill); {campaign.betaAdmissions} unique beta admissions from backup-code redemptions and newly recorded KOL-link grants (link-admission history before tracking rollout is unavailable); {campaign.clicks} link click requests (repeat visits and bots may be included); {campaign.orderWallets} signed wallets with browser-reported order events.</p>
        <p className="mt-1">Browser reports: {campaign.reportedFills} reported fill events and {fmtUsd(campaign.reportedVolume)} reported volume. These are not verified exchange executions and must not be used for payouts or financial reporting.</p>
        <p className="mt-1">Polymarket builder receipts: {campaign.attributedReceiptFills == null ? 'unavailable' : `${campaign.attributedReceiptFills} deduplicated receipt rows, ${fmtUsd(campaign.attributedReceiptVolume ?? 0)} receipt notional, ${campaign.attributedReceiptTraders} matched trader(s); buy/sell rows ${campaign.attributedReceiptBuyFills}/${campaign.attributedReceiptSellFills}; maker/taker rows ${campaign.attributedReceiptMakerFills}/${campaign.attributedReceiptTakerFills}; buy/sell notional ${fmtUsd(campaign.attributedReceiptBuyNotional ?? 0)} / ${fmtUsd(campaign.attributedReceiptSellNotional ?? 0)}`}. Receipt rows may describe executions within the same trade; side notionals are descriptive and should not be added as independent venue-wide volume. Receipts include only fills attributed to the configured builder and matched by worker-generated HMAC fingerprint.</p>
        <p className="mt-1">Deposits and withdrawals are not available from authoritative funding records in this KOL report; no browser-reported transfer is counted as settled funds.</p>
      </div>
      {activityUser && <Dialog open onClose={() => { setActivityUser(null); setActivity(null); }} title={`User activity · ${activityUser.wallet.slice(0, 8)}…${activityUser.wallet.slice(-6)}`} size="xl">
        <div className="space-y-3 text-xs">
          {activityBusy && <p role="status" className="text-text-muted">Loading source records…</p>}
          {activityError && <p role="alert" className="text-amber-100">Activity records unavailable: {activityError}</p>}
          {activity && <>
            <div className="rounded-lg border border-border p-3"><p><strong>Acquisition:</strong> {activity.attribution.referralCode} · campaign #{activity.attribution.campaignId} · link #{activity.attribution.linkId}</p><p className="mt-1 text-text-muted">First click {new Date(activity.attribution.firstClickAt).toLocaleString('en-GB', { timeZone: 'UTC' })} UTC · attributed {new Date(activity.attribution.attributedAt).toLocaleString('en-GB', { timeZone: 'UTC' })} UTC · Rewards joined {new Date(activity.attribution.rewardsJoinedAt).toLocaleString('en-GB', { timeZone: 'UTC' })} UTC</p></div>
            {activity.receiptMetrics.available === false && <p className="text-amber-100">Verified builder receipt source unavailable: {activity.receiptMetrics.reason ?? 'collector or mapping is not current'}.</p>}
            <div className="flex flex-wrap gap-2"><Button size="sm" variant="ghost" onClick={() => downloadCsv(`perpsx-user-${campaign.id}-reported-activity.csv`, ['event_id', 'event_time_utc', 'event_type', 'market', 'side', 'reported_notional', 'reason', 'source', 'identity_kind'], activity.reportedActivity.map((event) => [event.id, event.at, event.type, event.market, event.side, event.notional, event.reason, event.source, event.identityKind]))}>Export reported events</Button>
              {activity.verifiedExecutions && <Button size="sm" variant="ghost" onClick={() => downloadCsv(`perpsx-user-${campaign.id}-verified-receipts.csv`, ['earning_id', 'trade_id', 'order_id', 'instrument_id', 'side', 'liquidity_side', 'notional', 'fee_asset', 'builder_fee', 'timestamp_utc', 'source'], activity.verifiedExecutions!.map((event) => [event.earningId, event.tradeId, event.orderId, event.instrumentId, event.side, event.liquiditySide, event.notional, event.feeAsset, event.builderFee, event.at, event.source]))}>Export verified receipts</Button>}</div>
            <section><h3 className="font-medium">Polymarket builder receipts {activity.verifiedExecutions == null ? '· unavailable' : `· ${activity.verifiedExecutions.length} record(s)`}</h3>{activity.verifiedExecutions?.length ? <div className="max-h-56 overflow-auto rounded-lg border border-border"><table className="data-table w-full min-w-[820px]"><thead className="sticky top-0 bg-surface-2 text-text-muted"><tr>{['UTC time', 'Earning ID', 'Trade ID', 'Order', 'Market ID', 'Side', 'Maker/taker', 'Notional', 'Builder fee'].map((h) => <th key={h} className="px-2 py-2 text-left">{h}</th>)}</tr></thead><tbody>{activity.verifiedExecutions.map((event) => <tr key={event.earningId} className="border-t border-border/60"><td className="px-2 py-2">{new Date(event.at).toLocaleString('en-GB', { timeZone: 'UTC' })}</td><td className="px-2 py-2 font-mono">{event.earningId}</td><td className="px-2 py-2 font-mono">{event.tradeId}</td><td className="px-2 py-2 font-mono">{event.orderId}</td><td className="px-2 py-2">{event.instrumentId}</td><td className="px-2 py-2">{event.side}</td><td className="px-2 py-2">{event.liquiditySide}</td><td className="px-2 py-2">{fmtUsd(event.notional)}</td><td className="px-2 py-2">{event.builderFee} {event.feeAsset}</td></tr>)}</tbody></table></div> : <p className="mt-2 text-text-muted">No matched builder receipt in this window. This does not establish that the user made no other trades.</p>}</section>
            <section><h3 className="font-medium">PerpsX browser-reported activity · {activity.reportedActivity.length} event(s)</h3><p className="my-1 text-text-dim">These event reports are not authoritative Polymarket order, execution, or funding records.</p>{activity.reportedActivity.length ? <div className="max-h-48 overflow-auto rounded-lg border border-border">{activity.reportedActivity.map((event) => <div key={event.id} className="grid gap-1 border-b border-border/60 px-2 py-2 sm:grid-cols-[180px_130px_1fr_auto]"><span>{new Date(event.at).toLocaleString('en-GB', { timeZone: 'UTC' })} UTC</span><span>{event.type}</span><span>{event.market ?? '—'}{event.side ? ` · ${event.side}` : ''}{event.reason ? ` · ${event.reason}` : ''}</span><span>{event.notional == null ? '—' : fmtUsd(event.notional)} · reported</span></div>)}</div> : <p className="mt-2 text-text-muted">No reported app events in this window.</p>}</section>
            <p className="border-t border-border pt-2 text-text-dim">Funding records, private account order states, and account creation date are unavailable from a supported account-wide source. This detail is partial and does not represent all PerpsX trading activity.</p>
          </>}
        </div>
      </Dialog>}
      <div className="flex justify-end"><Button size="sm" variant="ghost" onClick={onClose}>Close</Button></div>
    </div>
  </Dialog>;
}
