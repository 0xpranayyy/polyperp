'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import {
  Check, Copy, Crown, Flame, Gift, Lock, Medal, Sparkles, Target, Trophy, Users, Zap,
} from 'lucide-react';
import { REWARDS_CONFIG, TIERS } from '@polyperp/shared';
import { Card, EmptyState, Skeleton, Tabs } from '@/components/ui';
import { rewardsApi, shortAddress, useRewardsStore, type LeaderboardRow, type RewardsProfile } from '@/lib/rewards-client';

export const TIER_COLORS: Record<string, string> = {
  bronze: '#d79a5b',
  silver: '#cfd6dc',
  gold: '#ffd54f',
  platinum: '#9be7ff',
  diamond: '#c3a6ff',
};

export const fmtPts = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: n < 100 ? 2 : 0 });

function useCountdown(end: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(t);
  }, []);
  const ms = Math.max(0, end - now);
  const d = Math.floor(ms / 86_400_000);
  const h = Math.floor((ms % 86_400_000) / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return d > 0 ? `${d}d ${h}h` : `${h}h ${m}m`;
}

export function TierBadge({ tier, label, size = 'md' }: { tier: string; label: string; size?: 'sm' | 'md' }) {
  const color = TIER_COLORS[tier] ?? TIER_COLORS.bronze;
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1.5 rounded-full font-semibold border',
        size === 'sm' ? 'px-2 py-0.5 text-micro' : 'px-3 py-1 text-xs',
      )}
      style={{ color, borderColor: `${color}55`, background: `${color}14` }}
    >
      <Crown aria-hidden="true" size={size === 'sm' ? 10 : 12} />
      {label}
    </span>
  );
}

function ProgressBar({ value, color, label }: { value: number; color?: string; label: string }) {
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}
      className="h-2 rounded-full bg-surface-3 overflow-hidden">
      <div
        className="h-full rounded-full transition-[width] duration-700"
        style={{ width: `${pct}%`, background: color ?? 'var(--color-brand)' }}
      />
    </div>
  );
}

export function RewardsHero({ profile }: { profile: RewardsProfile }) {
  const { tier, season, streak } = profile;
  const color = TIER_COLORS[tier.tier];
  const endsIn = useCountdown(season.end);
  return (
    <Card className="relative overflow-hidden gradient-border !p-0">
      <div aria-hidden="true" className="absolute -top-24 -right-24 w-72 h-72 rounded-full blur-3xl opacity-25"
        style={{ background: color }} />
      <div className="relative p-5 sm:p-7 grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-4">
            <TierBadge tier={tier.tier} label={tier.label} />
            <span className="text-micro uppercase tracking-[var(--tracking-eyebrow)] text-text-dim">
              Season {season.id} · ends in {endsIn}
            </span>
          </div>
          <p className="text-xs text-text-muted">Points this season</p>
          <p className="font-data text-4xl sm:text-5xl font-semibold tracking-[var(--tracking-display)] tabular-nums mt-1">
            {fmtPts(season.points)}
          </p>
          <div className="mt-5 max-w-md">
            <div className="flex items-center justify-between text-xs mb-2">
              <span className="text-text-muted">
                {tier.next ? <>{fmtPts(tier.pointsToNext)} pts to <span style={{ color: TIER_COLORS[tier.next.tier] }}>{tier.next.label}</span></> : 'Top tier reached'}
              </span>
              <span className="text-text-dim tabular-nums">{fmtPts(profile.lifetimePoints)} lifetime</span>
            </div>
            <ProgressBar value={tier.progress} color={color} label={`Progress to ${tier.next?.label ?? 'top tier'}`} />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 self-end">
          <HeroStat icon={Trophy} label="Season rank" value={season.rank ? `#${season.rank}` : '—'}
            sub={season.participants
              ? `of ${season.participants.toLocaleString()}${profile.lifetimeRank ? ` · all-time #${profile.lifetimeRank}` : ''}`
              : 'Trade to rank'} />
          <HeroStat icon={Flame} label="Streak" value={`${streak.current}d`} sub={`Best ${streak.best}d`}
            accent={streak.current >= REWARDS_CONFIG.streakBonusFromDay ? '#ff9f43' : undefined} />
          <HeroStat icon={Zap} label="Multiplier" value={`×${tier.multiplier.toFixed(2)}`} sub={`${tier.label} tier`} />
          <HeroStat icon={Users} label="Referrals" value={String(profile.referrals.count)} sub={`${fmtPts(profile.referrals.points)} pts`} />
        </div>
      </div>
    </Card>
  );
}

function HeroStat({ icon: Icon, label, value, sub, accent }: {
  icon: typeof Trophy; label: string; value: string; sub: string; accent?: string;
}) {
  return (
    <div className="rounded-[var(--radius-control)] border border-glass-border bg-glass p-3 min-w-0">
      <p className="flex items-center gap-1.5 text-micro uppercase tracking-wider text-text-dim">
        <Icon aria-hidden="true" size={12} style={accent ? { color: accent } : undefined} />{label}
      </p>
      <p className="font-data text-xl font-semibold tabular-nums mt-1 truncate" style={accent ? { color: accent } : undefined}>{value}</p>
      <p className="text-micro text-text-dim truncate">{sub}</p>
    </div>
  );
}

export function QuestsCard({ profile }: { profile: RewardsProfile }) {
  const done = profile.quests.filter((q) => q.complete).length;
  return (
    <Card className="!p-5">
      <div className="flex items-center justify-between mb-4">
        <h2 className="flex items-center gap-2 text-sm font-semibold"><Target aria-hidden="true" size={16} className="text-brand" />Daily quests</h2>
        <span className="text-xs text-text-dim tabular-nums">{done}/{profile.quests.length} · resets 00:00 UTC</span>
      </div>
      <ul className="space-y-3">
        {profile.quests.map((q) => {
          // Floor so $999.60 never displays as a completed $1,000.
          const shown = Math.floor(Math.min(q.value, q.target));
          const value = q.target >= 1000 ? `$${shown.toLocaleString()}` : shown;
          const target = q.target >= 1000 ? `$${q.target.toLocaleString()}` : q.target;
          return (
            <li key={q.id} className={clsx('rounded-[var(--radius-control)] border p-3', q.complete ? 'border-brand/30 bg-brand-dim' : 'border-border bg-surface-2/50')}>
              <div className="flex items-center justify-between gap-3 mb-2">
                <span className="flex items-center gap-2 text-sm min-w-0">
                  {q.complete
                    ? <Check aria-hidden="true" size={14} className="text-brand shrink-0" />
                    : <span aria-hidden="true" className="w-3.5 h-3.5 rounded-full border border-border-hover shrink-0" />}
                  <span className="truncate">{q.title}</span>
                </span>
                <span className="text-xs font-medium text-brand shrink-0">+{q.points}</span>
              </div>
              <ProgressBar value={q.value / q.target} label={`${q.title}: ${value} of ${target}`} />
              <p className="text-micro text-text-dim mt-1.5 tabular-nums">{value} / {target}</p>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

export function ReferralCard({ profile }: { profile: RewardsProfile }) {
  const [copied, setCopied] = useState(false);
  const link = typeof window === 'undefined' ? '' : `${window.location.origin}/?ref=${profile.referralCode}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch { /* clipboard blocked; the link is still selectable */ }
  };
  return (
    <Card className="!p-5">
      <h2 className="flex items-center gap-2 text-sm font-semibold mb-1"><Gift aria-hidden="true" size={16} className="text-brand" />Invite traders</h2>
      <p className="text-xs text-text-muted mb-4">
        Earn {Math.round(REWARDS_CONFIG.referralShare * 100)}% of the volume points your referrals earn. They get a {REWARDS_CONFIG.welcomeBonus}-point
        welcome bonus after their first ${REWARDS_CONFIG.welcomeBonusVolumeUsd} of volume.
      </p>
      <div className="flex items-center gap-2 rounded-[var(--radius-control)] border border-border bg-surface-2 pl-3 pr-1 py-1">
        <code className="flex-1 min-w-0 truncate text-xs text-text-muted select-all">{link || profile.referralCode}</code>
        <button type="button" onClick={copy} aria-label="Copy referral link"
          className="flex items-center gap-1 rounded-[calc(var(--radius-control)-4px)] bg-white text-black px-2.5 py-1.5 text-xs font-medium focus-ring">
          {copied ? <Check aria-hidden="true" size={12} /> : <Copy aria-hidden="true" size={12} />}{copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <p className="sr-only" aria-live="polite">{copied ? 'Referral link copied' : ''}</p>
      <div className="grid grid-cols-2 gap-3 mt-4 text-center">
        <div className="rounded-[var(--radius-control)] bg-surface-2/60 py-2.5">
          <p className="font-data text-lg font-semibold tabular-nums">{profile.referrals.count}</p>
          <p className="text-micro text-text-dim">Traders referred</p>
        </div>
        <div className="rounded-[var(--radius-control)] bg-surface-2/60 py-2.5">
          <p className="font-data text-lg font-semibold tabular-nums">{fmtPts(profile.referrals.points)}</p>
          <p className="text-micro text-text-dim">Points earned</p>
        </div>
      </div>
      <p className="text-micro text-text-dim mt-3">Code <span className="font-mono text-text-muted">{profile.referralCode}</span></p>
    </Card>
  );
}

export function AchievementsGrid({ profile }: { profile: RewardsProfile }) {
  const unlocked = profile.achievements.filter((a) => a.unlockedAt).length;
  // The locked badge you are closest to gets a highlight, so there is always an obvious next goal.
  const nextUp = profile.achievements
    .filter((a) => !a.unlockedAt && a.progress > 0)
    .sort((a, b) => b.progress - a.progress)[0]?.id;
  const fmtValue = (id: string, n: number) =>
    id.startsWith('volume-') ? `$${Math.floor(n).toLocaleString()}` : Math.floor(n).toLocaleString();
  return (
    <section aria-labelledby="achievements-heading">
      <div className="flex items-center justify-between mb-3">
        <h2 id="achievements-heading" className="flex items-center gap-2 text-sm font-semibold"><Medal aria-hidden="true" size={16} className="text-brand" />Achievements</h2>
        <span className="text-xs text-text-dim tabular-nums">{unlocked}/{profile.achievements.length} unlocked</span>
      </div>
      <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
        {profile.achievements.map((a) => {
          const on = !!a.unlockedAt;
          return (
            <li key={a.id} className={clsx(
              'relative rounded-[var(--radius-panel)] border p-4 transition-colors',
              on ? 'border-brand/25 bg-gradient-to-br from-brand/10 to-transparent'
                : a.id === nextUp ? 'border-white/20 bg-surface' : 'border-border bg-surface',
            )}>
              {a.id === nextUp && (
                <span className="absolute top-3 right-3 rounded-full bg-white/10 px-2 py-0.5 text-micro font-medium text-white">Next up</span>
              )}
              <span className={clsx('flex items-center justify-center w-9 h-9 rounded-full mb-3',
                on ? 'bg-brand text-black' : 'bg-surface-3 text-text-ghost')}>
                {on ? <Sparkles aria-hidden="true" size={16} /> : <Lock aria-hidden="true" size={14} />}
              </span>
              <p className={clsx('text-sm font-medium', !on && 'text-text-muted')}>{a.title}</p>
              <p className="text-xs text-text-dim mt-0.5">{a.description}</p>
              <p className="text-micro mt-2 tabular-nums">
                <span className={on ? 'text-brand' : 'text-text-dim'}>+{a.points} pts</span>
                {on && <span className="text-text-dim"> · {new Date(a.unlockedAt!).toLocaleDateString()}</span>}
              </p>
              {!on && (
                <div className="mt-2.5">
                  <ProgressBar value={a.progress} color="rgba(255,255,255,0.55)" label={`${a.title} progress`} />
                  <p className="text-micro text-text-dim mt-1 tabular-nums">{fmtValue(a.id, Math.min(a.value, a.target))} / {fmtValue(a.id, a.target)}</p>
                </div>
              )}
              <span className="sr-only">{on ? 'Unlocked' : 'Locked'}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function Leaderboard() {
  const [scope, setScope] = useState<'season' | 'all'>('season');
  const [rows, setRows] = useState<LeaderboardRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const profile = useRewardsStore((st) => st.profile);
  const me = profile ? shortAddress(profile.address) : null;
  const myRank = scope === 'season' ? profile?.season.rank : profile?.lifetimeRank;
  const myPoints = scope === 'season' ? profile?.season.points : profile?.lifetimePoints;

  useEffect(() => {
    let cancelled = false;
    setRows(null);
    setFailed(false);
    rewardsApi.leaderboard(scope)
      .then((b) => { if (!cancelled) setRows(b.rows); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [scope]);

  return (
    <Card padding={false} className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 border-b border-border">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold"><Trophy aria-hidden="true" size={16} className="text-brand" />Leaderboard</h2>
          <p className="text-micro text-text-dim mt-0.5">Self-reported fills, checked against Polymarket&apos;s public trades.</p>
        </div>
        <Tabs size="sm" label="Leaderboard period" tabs={[{ id: 'season', label: 'This week' }, { id: 'all', label: 'All time' }]} active={scope}
          onChange={(id) => setScope(id as 'season' | 'all')} />
      </div>
      {failed ? (
        <EmptyState title="Leaderboard unavailable" description="Try again in a moment." />
      ) : rows === null ? (
        <div className="p-4 space-y-2">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-9 w-full" />)}</div>
      ) : rows.length === 0 ? (
        <EmptyState title="No ranked traders yet" description="Place a trade to claim the top spot this week." />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">{scope === 'season' ? 'This week' : 'All-time'} rewards leaderboard</caption>
            <thead>
              <tr className="text-left text-micro uppercase tracking-wider text-text-dim">
                <th scope="col" className="px-4 py-2 font-medium w-14">#</th>
                <th scope="col" className="px-4 py-2 font-medium">Trader</th>
                <th scope="col" className="px-4 py-2 font-medium hidden sm:table-cell">Tier</th>
                <th scope="col" className="px-4 py-2 font-medium text-right">Points</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((r) => {
                const isYou = r.address === me;
                return (
                <tr key={`${r.rank}-${r.address}`} className={clsx(isYou && 'bg-brand-dim')}>
                  <td className="px-4 py-2.5 tabular-nums">
                    {r.rank <= 3
                      ? <span className="inline-flex w-6 h-6 items-center justify-center rounded-full text-micro font-bold text-black"
                        style={{ background: ['#ffd54f', '#cfd6dc', '#d79a5b'][r.rank - 1] }}>{r.rank}</span>
                      : <span className="text-text-muted pl-1.5">{r.rank}</span>}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs">
                    {r.address}{isYou && <span className="ml-2 font-sans text-micro font-semibold text-brand">You</span>}
                  </td>
                  <td className="px-4 py-2.5 hidden sm:table-cell">
                    <TierBadge tier={r.tier.toLowerCase()} label={r.tier} size="sm" />
                  </td>
                  <td className="px-4 py-2.5 text-right font-data tabular-nums">{fmtPts(r.points)}</td>
                </tr>
                );
              })}
              {/* Outside the top rows: pin your own position so you always know where you stand. */}
              {me && profile && myRank && myPoints != null && !rows.some((r) => r.address === me) && (
                <tr className="bg-brand-dim border-t-2 border-brand/30">
                  <td className="px-4 py-2.5 tabular-nums"><span className="text-text-muted pl-1.5">{myRank}</span></td>
                  <td className="px-4 py-2.5 font-mono text-xs">{me}<span className="ml-2 font-sans text-micro font-semibold text-brand">You</span></td>
                  <td className="px-4 py-2.5 hidden sm:table-cell"><TierBadge tier={profile.tier.tier} label={profile.tier.label} size="sm" /></td>
                  <td className="px-4 py-2.5 text-right font-data tabular-nums">{fmtPts(myPoints)}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

const KIND_LABEL: Record<string, string> = {
  volume: 'Trading volume', achievement: 'Achievement', streak: 'Streak bonus', quest: 'Daily quest', referral: 'Referral share', welcome: 'Welcome bonus',
};

type ActivityRow = { kind: string; label: string; points: number; createdAt: string; count: number };

/** Collapse runs of volume entries ("Trading volume · 8 fills") so bonuses are not buried. */
function groupActivity(recent: RewardsProfile['recent']): ActivityRow[] {
  const out: ActivityRow[] = [];
  for (const r of recent) {
    const prev = out[out.length - 1];
    if (r.kind === 'volume' && prev?.kind === 'volume') {
      prev.points += r.points;
      prev.count += 1;
    } else {
      out.push({ kind: r.kind, label: r.label ?? KIND_LABEL[r.kind] ?? r.kind, points: r.points, createdAt: r.createdAt, count: 1 });
    }
  }
  return out;
}

export function RecentActivity({ profile }: { profile: RewardsProfile }) {
  const rows = groupActivity(profile.recent);
  return (
    <Card padding={false}>
      <h2 className="text-sm font-semibold px-4 pt-4 pb-3">Recent points</h2>
      {profile.recent.length === 0 ? (
        <EmptyState title="No points yet" description="Trade on PerpsX and your points appear here within a minute." />
      ) : (
        <ul className="divide-y divide-border">
          {rows.map((r, i) => (
            <li key={i} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
              <span className="min-w-0">
                <span className="block truncate">{r.kind === 'volume' && r.count > 1 ? `Trading volume · ${r.count} fills` : r.label}</span>
                <span className="block text-micro text-text-dim">{KIND_LABEL[r.kind] ?? r.kind} · {new Date(r.createdAt).toLocaleString()}</span>
              </span>
              <span className="font-data tabular-nums text-brand shrink-0">+{fmtPts(r.points)}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function HowPointsWork() {
  return (
    <Card className="!p-5">
      <h2 className="text-sm font-semibold mb-4">How points work</h2>
      <div className="grid gap-5 md:grid-cols-2">
        <ul className="space-y-2.5 text-sm text-text-muted">
          <li><span className="text-white font-medium">1 point per ${REWARDS_CONFIG.usdPerPoint}</span> of notional you trade, ×{REWARDS_CONFIG.makerMultiplier} on maker fills.</li>
          <li>Up to <span className="text-white font-medium">{REWARDS_CONFIG.dailyVolumeCap.toLocaleString()}</span> volume points per day. Liquidations and settlements earn nothing.</li>
          <li>Trade on <span className="text-white font-medium">{REWARDS_CONFIG.streakBonusFromDay}+ days in a row</span> for a daily streak bonus of up to {REWARDS_CONFIG.streakBonusCap} points.</li>
          <li>Three <span className="text-white font-medium">daily quests</span> and one-off <span className="text-white font-medium">achievements</span> add bonus points.</li>
          <li>Seasons run weekly from Monday 00:00 UTC. Lifetime points set your tier.</li>
          <li>Fills sync from this browser about once a minute while PerpsX is open, and each one is checked against Polymarket&apos;s public trade record. Fills older than 7 days are not counted.</li>
        </ul>
        <div>
          <table className="w-full text-sm">
            <caption className="sr-only">Tiers</caption>
            <thead>
              <tr className="text-left text-micro uppercase tracking-wider text-text-dim">
                <th scope="col" className="py-1.5 font-medium">Tier</th>
                <th scope="col" className="py-1.5 font-medium text-right">Lifetime points</th>
                <th scope="col" className="py-1.5 font-medium text-right">Multiplier</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {TIERS.map((t) => (
                <tr key={t.id}>
                  <td className="py-2"><TierBadge tier={t.id} label={t.label} size="sm" /></td>
                  <td className="py-2 text-right font-data tabular-nums text-text-muted">{t.minPoints.toLocaleString()}+</td>
                  <td className="py-2 text-right font-data tabular-nums text-text-muted">×{t.multiplier.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <p className="text-xs text-text-dim mt-5 border-t border-border pt-4">
        Points have no cash value. They are not a token, security, or claim on PerpsX, cannot be transferred or sold, and may be
        adjusted, reset, or withdrawn, including for abuse. See the <Link href="/legal/rewards" className="underline hover:text-white">Rewards Terms</Link>.
      </p>
    </Card>
  );
}

export function RewardsSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading rewards">
      <Skeleton className="h-56 w-full rounded-[var(--radius-panel)]" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-64 w-full rounded-[var(--radius-panel)]" />
        <Skeleton className="h-64 w-full rounded-[var(--radius-panel)]" />
      </div>
    </div>
  );
}

/** What Rewards has counted for this account so far. */
export function RewardsStatsStrip({ profile }: { profile: RewardsProfile }) {
  const s = profile.stats;
  const items = [
    { label: 'Fills counted', value: s.fillCount.toLocaleString() },
    { label: 'Volume counted', value: `$${Math.round(s.lifetimeVolumeUsd).toLocaleString()}` },
    { label: 'Markets traded', value: s.distinctMarkets.toLocaleString() },
    { label: 'Maker fills', value: s.makerFills.toLocaleString() },
    { label: 'Best streak', value: `${s.bestStreak}d` },
    { label: 'Achievements', value: `${profile.achievements.filter((a) => a.unlockedAt).length}/${profile.achievements.length}` },
  ];
  return (
    <Card padding={false}>
      <dl className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 lg:divide-x divide-white/[0.06]">
        {items.map((i) => (
          <div key={i.label} className="px-4 py-3.5">
            <dt className="text-[10px] font-semibold uppercase tracking-[0.14em] text-text-dim">{i.label}</dt>
            <dd className="mt-1 font-data text-base font-semibold tabular-nums">{i.value}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

/** Guest view: the three steps and the tier ladder, before joining. */
export function RewardsHowItWorks() {
  const steps = [
    { n: 1, title: 'Join with one signature', body: 'Sign a message with your wallet. No transaction and no gas.' },
    { n: 2, title: 'Trade on PerpsX', body: 'Your fills sync about once a minute and are checked against Polymarket’s public trades.' },
    { n: 3, title: 'Earn and climb', body: 'Points from volume, quests, streaks and achievements raise your tier and multiplier.' },
  ];
  return (
    <div className="grid gap-4 lg:grid-cols-[1.1fr_1fr]">
      <Card className="!p-5">
        <h2 className="mb-4 text-sm font-semibold">How it works</h2>
        <ol className="space-y-4">
          {steps.map((s) => (
            <li key={s.n} className="flex gap-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-brand/30 bg-brand/[0.08] text-xs font-semibold text-brand">{s.n}</span>
              <div>
                <p className="text-sm font-medium">{s.title}</p>
                <p className="mt-0.5 text-xs text-text-dim">{s.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </Card>
      <Card className="!p-5">
        <h2 className="mb-4 text-sm font-semibold">Tier ladder</h2>
        <ol className="space-y-2">
          {TIERS.map((t, i) => (
            <li key={t.id} className="flex items-center gap-3">
              <span className="relative h-8 flex-1">
                <span aria-hidden className="absolute inset-y-0 left-0 rounded-[calc(var(--radius-control)-4px)] border"
                  style={{ width: `${36 + i * 16}%`, borderColor: `${TIER_COLORS[t.id]}55`, background: `linear-gradient(90deg, ${TIER_COLORS[t.id]}26, transparent)` }} />
              </span>
              <span className="w-32 shrink-0">
                <span className="block text-sm font-medium" style={{ color: TIER_COLORS[t.id] }}>{t.label}</span>
                <span className="block text-micro text-text-dim tabular-nums">{t.minPoints.toLocaleString()}+ pts · ×{t.multiplier.toFixed(2)}</span>
              </span>
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}
