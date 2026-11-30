import {
  ACHIEVEMENTS,
  achievementProgress,
  REWARDS_CONFIG,
  TIERS,
  applyDailyCap,
  dailyQuests,
  evaluateAchievements,
  fillNotional,
  isReferralCode,
  makeReferralCode,
  questProgress,
  referralCredit,
  roundPoints,
  seasonFor,
  streakBonus,
  streakFrom,
  tierFor,
  utcDay,
  volumePoints,
  type AchievementStats,
  type DayStats,
  type TierProgress,
} from '@polyperp/shared';
import { eraseRewardsAccount } from './erasure';
import type { Db } from './db';
import { recordAppActivity } from '../activity/ingest';
import { fillKey, type ClaimedFill, type TradeVerifier } from './verify';

export class RewardsError extends Error {
  constructor(public code: string, public status: number, message?: string) {
    super(message ?? code);
  }
}

/** Ingest calls one address may make per minute. */
const INGEST_PER_MINUTE = 6;
const DAY_MS = 86_400_000;

interface AccountRow {
  address: string;
  referral_code: string;
  referred_by: string | null;
  joined_at: Date;
  lifetime_points: number;
  lifetime_volume_usd: number;
  current_streak: number;
  best_streak: number;
  last_active_day: string | null;
  welcome_awarded: boolean;
}

const seasonOfDay = (day: string) => seasonFor(Date.parse(`${day}T00:00:00Z`)).id;

export function normalizeAddress(address: string): string {
  const a = address.trim().toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(a)) throw new RewardsError('invalid_address', 400);
  return a;
}

export function shortAddress(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

async function getAccount(db: Db, address: string): Promise<AccountRow | null> {
  const rows = await db.query<AccountRow>('select * from rewards_accounts where address = $1', [address]);
  return rows[0] ?? null;
}

async function award(
  db: Db,
  address: string,
  kind: 'volume' | 'achievement' | 'streak' | 'quest' | 'referral' | 'welcome',
  refId: string,
  points: number,
  season: string,
  label: string,
): Promise<number> {
  const pts = roundPoints(points);
  if (pts <= 0) return 0;
  const rows = await db.query(
    `insert into rewards_ledger (address, season, kind, ref_id, points, label)
     values ($1, $2, $3, $4, $5, $6) on conflict (ref_id) do nothing returning id`,
    [address, season, kind, refId, pts, label],
  );
  return rows.length ? pts : 0;
}

async function refreshTotals(db: Db, address: string, seasons: Iterable<string>): Promise<void> {
  await db.query(
    `update rewards_accounts set lifetime_points =
       coalesce((select round(sum(points), 2) from rewards_ledger where address = $1), 0)
     where address = $1`,
    [address],
  );
  for (const season of new Set(seasons)) {
    await db.query(
      `insert into rewards_season_totals (season, address, points)
       select $2, $1, coalesce(round(sum(points), 2), 0) from rewards_ledger where address = $1 and season = $2
       on conflict (season, address) do update set points = excluded.points`,
      [address, season],
    );
  }
}

async function dayStats(db: Db, address: string, day: string): Promise<DayStats> {
  const [r] = await db.query<{ fills: number; markets: number; makers: number; volume: number }>(
    `select count(*)::int as fills, count(distinct instrument_id)::int as markets,
            (count(*) filter (where is_maker))::int as makers, coalesce(sum(notional_usd), 0)::float8 as volume
     from rewards_fills where address = $1 and day = $2`,
    [address, day],
  );
  return { fills: r.fills, distinctMarkets: r.markets, makerFills: r.makers, volumeUsd: r.volume };
}

export interface UnlockSummary {
  id: string;
  title: string;
  points: number;
}

/**
 * Recompute everything derived from an address's fills: streak, achievements,
 * daily quests and the referral welcome bonus. Ledger ref ids make every award
 * idempotent, so calling this twice never double-pays.
 */
async function fillTotals(db: Db, address: string) {
  const [s] = await db.query<{ fills: number; markets: number; classes: number; makers: number; volume: number }>(
    `select count(*)::int as fills, count(distinct instrument_id)::int as markets,
            count(distinct asset_class)::int as classes, (count(*) filter (where is_maker))::int as makers,
            coalesce(sum(notional_usd), 0)::float8 as volume
     from rewards_fills where address = $1`,
    [address],
  );
  return s;
}

/**
 * Referrals that count toward achievements: referees with at least one
 * verified fill. Joining costs nothing but a signature, so counting bare
 * joins would let one person mint referral points with throwaway wallets.
 */
async function tradingReferrals(db: Db, address: string): Promise<number> {
  const [{ n }] = await db.query<{ n: number }>(
    `select count(*)::int as n from rewards_accounts a
     where a.referred_by = $1 and exists (select 1 from rewards_fills f where f.address = a.address)`,
    [address],
  );
  return n;
}

async function refreshDerived(db: Db, address: string, now: number, touchedDays: string[]) {
  const today = utcDay(now);
  const s = await fillTotals(db, address);
  const days = (await db.query<{ day: string }>(
    'select distinct day from rewards_fills where address = $1 order by day',
    [address],
  )).map((r) => r.day);
  const referrals = await tradingReferrals(db, address);
  const account = (await getAccount(db, address))!;
  const streak = streakFrom(days, today);
  const best = Math.max(streak.best, account.best_streak);
  const seasons: string[] = [];
  const newAchievements: UnlockSummary[] = [];
  const questsCompleted: UnlockSummary[] = [];

  await db.query(
    `update rewards_accounts set current_streak = $2, best_streak = $3, last_active_day = $4, lifetime_volume_usd = $5
     where address = $1`,
    [address, streak.current, best, days[days.length - 1] ?? null, roundPoints(s.volume)],
  );

  for (const day of [...new Set(touchedDays)].sort()) {
    const asOf = streakFrom(days.filter((d) => d <= day), day).current;
    const season = seasonOfDay(day);
    if (await award(db, address, 'streak', `streak:${address}:${day}`, streakBonus(asOf), season, `${asOf}-day streak`)) {
      seasons.push(season);
    }
    const stats = await dayStats(db, address, day);
    for (const quest of dailyQuests(day)) {
      if (!questProgress(quest, stats).complete) continue;
      if (await award(db, address, 'quest', `quest:${address}:${day}:${quest.id}`, quest.points, season, quest.title)) {
        seasons.push(season);
        questsCompleted.push({ id: quest.id, title: quest.title, points: quest.points });
      }
    }
  }

  const unlocked = (await db.query<{ achievement_id: string }>(
    'select achievement_id from rewards_achievements where address = $1',
    [address],
  )).map((r) => r.achievement_id);
  const fresh = evaluateAchievements(
    {
      fillCount: s.fills,
      distinctMarkets: s.markets,
      distinctAssetClasses: s.classes,
      makerFills: s.makers,
      lifetimeVolumeUsd: s.volume,
      bestStreak: best,
      referrals,
    },
    unlocked,
  );
  const nowSeason = seasonFor(now).id;
  for (const a of fresh) {
    const inserted = await db.query(
      `insert into rewards_achievements (address, achievement_id, unlocked_at) values ($1, $2, $3)
       on conflict do nothing returning achievement_id`,
      [address, a.id, new Date(now)],
    );
    if (!inserted.length) continue;
    await award(db, address, 'achievement', `ach:${address}:${a.id}`, a.points, nowSeason, a.title);
    seasons.push(nowSeason);
    newAchievements.push({ id: a.id, title: a.title, points: a.points });
  }

  if (account.referred_by && !account.welcome_awarded && s.volume >= REWARDS_CONFIG.welcomeBonusVolumeUsd) {
    await award(db, address, 'welcome', `welcome:${address}`, REWARDS_CONFIG.welcomeBonus, nowSeason, 'Welcome bonus');
    await db.query('update rewards_accounts set welcome_awarded = true where address = $1', [address]);
    seasons.push(nowSeason);
  }

  return { seasons, newAchievements, questsCompleted };
}

export interface JoinInput {
  address: string;
  tradingAccount?: string | null;
  referralCode?: string | null;
  now: number;
  random?: () => number;
}

/** Idempotent: joining twice returns the existing account and ignores a new referral code. */
export type ReferralJoinResult = 'applied' | 'invalid' | 'self' | 'none' | 'already_joined';

export async function joinRewards(db: Db, input: JoinInput): Promise<{ created: boolean; referralCode: string; referralResult: ReferralJoinResult }> {
  const address = normalizeAddress(input.address);
  return db.tx(async (tx) => {
    const existing = await getAccount(tx, address);
    if (existing) return { created: false, referralCode: existing.referral_code, referralResult: 'already_joined' };

    let referrer: string | null = null;
    let referralResult: ReferralJoinResult = input.referralCode?.trim() ? 'invalid' : 'none';
    if (isReferralCode(input.referralCode)) {
      const [row] = await tx.query<{ address: string }>(
        'select address from rewards_accounts where referral_code = $1',
        [input.referralCode],
      );
      if (row?.address === address) referralResult = 'self';
      else if (row) {
        referrer = row.address;
        referralResult = 'applied';
      }
    }

    const tradingAccount = input.tradingAccount && /^0x[0-9a-fA-F]{40}$/.test(input.tradingAccount)
      ? input.tradingAccount.toLowerCase()
      : null;
    for (let i = 0; i < 8; i++) {
      const candidate = makeReferralCode(input.random);
      const inserted = await tx.query(
        `insert into rewards_accounts (address, trading_account, referral_code, referred_by, joined_at)
         values ($1, $2, $3, $4, $5) on conflict do nothing returning referral_code`,
        [address, tradingAccount, candidate, referrer, new Date(input.now)],
      );
      if (inserted.length) {
        await recordAppActivity(tx, { type: 'rewards_joined', ref: `rewards-joined:${address}`, reason: referrer ? 'referred' : 'direct' }, address, input.now);
        if (referrer) await recordAppActivity(tx, { type: 'referral_joined', ref: `rewards-referral:${address}`, reason: 'rewards_signup' }, referrer, input.now);
        if (referrer) {
          const derived = await refreshDerived(tx, referrer, input.now, []);
          await refreshTotals(tx, referrer, derived.seasons);
        }
        return { created: true, referralCode: candidate, referralResult };
      }

      // A simultaneous join for this address may have won while this request
      // was generating its code. Return that committed account idempotently.
      const raced = await getAccount(tx, address);
      if (raced) return { created: false, referralCode: raced.referral_code, referralResult: 'already_joined' };
    }
    throw new RewardsError('referral_code_exhausted', 500);
  });
}

export interface RejectedFill {
  tradeId: string;
  side: string;
  reason: string;
}

export interface IngestResult {
  accepted: number;
  rejected: RejectedFill[];
  /** Fills to resend later (verification budget exhausted or tape unavailable). */
  deferred: { tradeId: string; side: string }[];
  awarded: number;
  newAchievements: UnlockSummary[];
  questsCompleted: UnlockSummary[];
  lifetimePoints: number;
  tier: TierProgress;
}

function parseClaim(raw: unknown): (ClaimedFill & { isLiquidation: boolean; isSettlement: boolean }) | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const tradeId = typeof r.tradeId === 'string' || typeof r.tradeId === 'number' ? String(r.tradeId) : '';
  if (!/^[0-9A-Za-z_-]{1,64}$/.test(tradeId)) return null;
  const receiptId = typeof r.receiptId === 'string' && r.receiptId.length <= 160 && !/[\u0000-\u001f\u007f]/.test(r.receiptId) ? r.receiptId : undefined;
  const instrumentId = Number(r.instrumentId);
  const price = Number(r.price);
  const quantity = Number(r.quantity);
  const timestamp = Number(r.timestamp);
  if (!Number.isInteger(instrumentId) || instrumentId <= 0) return null;
  if (r.side !== 'buy' && r.side !== 'sell') return null;
  if (!Number.isFinite(price) || price <= 0) return null;
  if (!Number.isFinite(quantity) || quantity === 0) return null;
  if (!Number.isInteger(timestamp) || timestamp <= 0) return null;
  if (typeof r.isMaker !== 'boolean') return null;
  return {
    tradeId,
    ...(receiptId ? { receiptId } : {}),
    instrumentId,
    side: r.side,
    price,
    quantity: Math.abs(quantity),
    timestamp,
    isMaker: r.isMaker,
    isLiquidation: r.isLiquidation === true,
    isSettlement: r.isSettlement === true,
  };
}

async function consumeIngestBudget(db: Db, address: string, now: number): Promise<void> {
  const rows = await db.query<{ ingest_count: number }>(
    `update rewards_accounts set
       ingest_count = case when ingest_window_start is null or ingest_window_start < $2 then 1 else ingest_count + 1 end,
       ingest_window_start = case when ingest_window_start is null or ingest_window_start < $2 then $3 else ingest_window_start end
     where address = $1 returning ingest_count`,
    [address, new Date(now - 60_000), new Date(now)],
  );
  if (!rows.length) throw new RewardsError('not_joined', 403);
  if (rows[0].ingest_count > INGEST_PER_MINUTE) throw new RewardsError('rate_limited', 429);
}

export async function ingestFills(
  db: Db,
  input: { address: string; fills: unknown; now: number; verifier: TradeVerifier },
): Promise<IngestResult> {
  if (!input.verifier.ownershipVerified) {
    throw new RewardsError('fill_ownership_unverified', 503);
  }
  const address = normalizeAddress(input.address);
  const { now, verifier } = input;
  if (!Array.isArray(input.fills)) throw new RewardsError('invalid_body', 400);
  if (input.fills.length > REWARDS_CONFIG.maxBatch) throw new RewardsError('batch_too_large', 413);

  const account = await getAccount(db, address);
  if (!account) throw new RewardsError('not_joined', 403);
  await consumeIngestBudget(db, address, now);

  const rejected: RejectedFill[] = [];
  const candidates: ClaimedFill[] = [];
  const seen = new Set<string>();
  const seenTrades = new Set<string>();
  const oldest = now - REWARDS_CONFIG.maxFillAgeMs;

  for (const raw of input.fills) {
    const fill = parseClaim(raw);
    const r = raw as Record<string, unknown> | null;
    const ref = { tradeId: String(r?.tradeId ?? ''), side: String(r?.side ?? '') };
    if (!fill) { rejected.push({ ...ref, reason: 'invalid' }); continue; }
    if (fill.isLiquidation || fill.isSettlement) { rejected.push({ ...ref, reason: 'not_scored' }); continue; }
    if (fill.timestamp > now + 60_000) { rejected.push({ ...ref, reason: 'future' }); continue; }
    if (fill.timestamp < oldest) { rejected.push({ ...ref, reason: 'too_old' }); continue; }
    const key = fillKey(fill);
    if (seen.has(key)) { rejected.push({ ...ref, reason: 'duplicate' }); continue; }
    if (!fill.receiptId && seenTrades.has(fill.tradeId)) { rejected.push({ ...ref, reason: 'self_match' }); continue; }
    seen.add(key);
    if (!fill.receiptId) seenTrades.add(fill.tradeId);
    candidates.push(fill);
  }

  // Claims already on file. Each side of a trade can be claimed once, and one
  // address claiming both sides is trading with itself.
  const unclaimed: ClaimedFill[] = [];
  if (candidates.length) {
    const receiptIds = candidates.flatMap((c) => c.receiptId ? [fillKey(c)] : []);
    const tradeIds = [...new Set(candidates.filter((c) => !c.receiptId).map((c) => c.tradeId))];
    const existing = await db.query<{ trade_id: string; side: string; address: string }>(
      `select trade_id, side, address from rewards_fills where trade_id in (select jsonb_array_elements_text($1::jsonb))`,
      [JSON.stringify(tradeIds)],
    );
    const existingReceipts = receiptIds.length ? await db.query<{ receipt_id: string; address: string }>(
      'select receipt_id, address from rewards_fills where receipt_id in (select jsonb_array_elements_text($1::jsonb))',
      [JSON.stringify(receiptIds)],
    ) : [];
    for (const c of candidates) {
      if (c.receiptId) {
        const receipt = existingReceipts.find((e) => e.receipt_id === fillKey(c));
        if (receipt) rejected.push({ tradeId: c.tradeId, side: c.side, reason: receipt.address === address ? 'duplicate' : 'claimed' });
        else unclaimed.push(c);
        continue;
      }
      const sameSide = existing.find((e) => e.trade_id === c.tradeId && e.side === c.side);
      const otherSideMine = existing.find((e) => e.trade_id === c.tradeId && e.side !== c.side && e.address === address);
      if (sameSide) rejected.push({ tradeId: c.tradeId, side: c.side, reason: sameSide.address === address ? 'duplicate' : 'claimed' });
      else if (otherSideMine) rejected.push({ tradeId: c.tradeId, side: c.side, reason: 'self_match' });
      else unclaimed.push(c);
    }
  }

  const deferred: { tradeId: string; side: string }[] = [];
  const verified: ClaimedFill[] = [];
  if (unclaimed.length) {
    const outcomes = await verifier.verify(unclaimed);
    for (const c of unclaimed) {
      const o = outcomes.get(fillKey(c)) ?? { status: 'deferred' as const };
      if (o.status === 'match') verified.push(c);
      else if (o.status === 'deferred') deferred.push({ tradeId: c.tradeId, side: c.side });
      else rejected.push({ tradeId: c.tradeId, side: c.side, reason: o.reason });
    }
  }

  const classes = new Map<number, string | null>();
  for (const id of new Set(verified.map((v) => v.instrumentId))) {
    classes.set(id, await verifier.assetClass(id));
  }

  return db.tx(async (tx) => {
    // Serialize concurrent ingests for one address so the daily cap holds.
    await tx.query('select address from rewards_accounts where address = $1 for update', [address]);
    const fresh = (await getAccount(tx, address))!;
    // If an early fill crosses a tier floor, later fills in this same batch
    // should use the newly reached tier multiplier.
    let lifetimePoints = Number(fresh.lifetime_points);
    const earnedByDay = new Map<string, number>();
    const seasons: string[] = [];
    const referrerSeasons: string[] = [];
    const touchedDays: string[] = [];
    let accepted = 0;

    verified.sort((a, b) => a.timestamp - b.timestamp);
    for (const f of verified) {
      const day = utcDay(f.timestamp);
      if (!earnedByDay.has(day)) {
        const [row] = await tx.query<{ pts: number }>(
          'select coalesce(sum(points), 0)::float8 as pts from rewards_fills where address = $1 and day = $2',
          [address, day],
        );
        earnedByDay.set(day, row.pts);
      }
      const multiplier = tierFor(lifetimePoints).multiplier;
      const pts = applyDailyCap(earnedByDay.get(day)!, volumePoints(f, multiplier));
      const inserted = await tx.query(
        `insert into rewards_fills (trade_id, side, receipt_id, source, address, instrument_id, asset_class, price, quantity, notional_usd, is_maker, ts, day, points)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) on conflict do nothing returning trade_id`,
        [f.tradeId, f.side, fillKey(f), f.receiptId ? 'builder_receipt' : 'self_reported', address, f.instrumentId, classes.get(f.instrumentId) ?? null, f.price, f.quantity,
          roundPoints(fillNotional(f)), f.isMaker, new Date(f.timestamp), day, pts],
      );
      if (!inserted.length) {
        rejected.push({ tradeId: f.tradeId, side: f.side, reason: 'claimed' });
        continue;
      }
      accepted++;
      touchedDays.push(day);
      earnedByDay.set(day, earnedByDay.get(day)! + pts);
      const season = seasonFor(f.timestamp).id;
      const key = fillKey(f);
      const got = await award(tx, address, 'volume', `vol:${key}`, pts, season, 'Trading volume');
      if (got) {
        lifetimePoints += got;
        seasons.push(season);
      }
      if (fresh.referred_by && got) {
        if (await award(tx, fresh.referred_by, 'referral', `ref:${key}`, referralCredit(got), season, 'Referral share')) {
          referrerSeasons.push(season);
        }
      }
    }

    const derived = await refreshDerived(tx, address, now, touchedDays);
    await refreshTotals(tx, address, [...seasons, ...derived.seasons]);
    if (fresh.referred_by && accepted > 0) {
      // A referee's first verified fill is what qualifies the referral.
      const ref = await refreshDerived(tx, fresh.referred_by, now, []);
      referrerSeasons.push(...ref.seasons);
    }
    if (fresh.referred_by && referrerSeasons.length) await refreshTotals(tx, fresh.referred_by, referrerSeasons);

    const after = (await getAccount(tx, address))!;
    if (accepted > 0) await recordAppActivity(tx, { type: 'reward_earned', ref: `reward-earned:${address}:${now}`, reason: 'verified_fill_award' }, address, now);
    return {
      accepted,
      rejected,
      deferred,
      // Ledger delta, so streak and welcome bonuses are included.
      awarded: roundPoints(after.lifetime_points - fresh.lifetime_points),
      newAchievements: derived.newAchievements,
      questsCompleted: derived.questsCompleted,
      lifetimePoints: after.lifetime_points,
      tier: tierFor(after.lifetime_points),
    };
  });
}

export interface RewardsProfile {
  address: string;
  referralCode: string;
  joinedAt: string;
  lifetimePoints: number;
  lifetimeVolumeUsd: number;
  tier: TierProgress;
  season: { id: string; start: number; end: number; points: number; rank: number | null; participants: number };
  /** All-time rank by lifetime points; null until the account has points. */
  lifetimeRank: number | null;
  streak: { current: number; best: number };
  stats: AchievementStats;
  achievements: {
    id: string; title: string; description: string; points: number; unlockedAt: string | null;
    value: number; target: number; progress: number;
  }[];
  quests: { id: string; title: string; points: number; target: number; value: number; complete: boolean }[];
  referrals: { count: number; points: number };
  recent: { kind: string; label: string | null; points: number; createdAt: string }[];
}

export async function getProfile(db: Db, rawAddress: string, now: number): Promise<RewardsProfile | null> {
  const address = normalizeAddress(rawAddress);
  const account = await getAccount(db, address);
  if (!account) return null;
  const season = seasonFor(now);
  const today = utcDay(now);
  const yesterday = utcDay(now - DAY_MS);

  const [mine] = await db.query<{ points: number }>(
    'select points from rewards_season_totals where season = $1 and address = $2',
    [season.id, address],
  );
  const seasonPoints = mine?.points ?? 0;
  const [{ ahead, participants }] = await db.query<{ ahead: number; participants: number }>(
    `select (count(*) filter (where points > $2))::int as ahead, (count(*) filter (where points > 0))::int as participants
     from rewards_season_totals where season = $1`,
    [season.id, seasonPoints],
  );
  const unlocked = new Map(
    (await db.query<{ achievement_id: string; unlocked_at: Date }>(
      'select achievement_id, unlocked_at from rewards_achievements where address = $1',
      [address],
    )).map((r) => [r.achievement_id, new Date(r.unlocked_at).toISOString()]),
  );
  const todayStats = await dayStats(db, address, today);
  const [refs] = await db.query<{ count: number }>(
    'select count(*)::int as count from rewards_accounts where referred_by = $1',
    [address],
  );
  const [refPts] = await db.query<{ points: number }>(
    `select coalesce(sum(points), 0)::float8 as points from rewards_ledger where address = $1 and kind = 'referral'`,
    [address],
  );
  const recent = await db.query<{ kind: string; label: string | null; points: number; created_at: Date }>(
    'select kind, label, points, created_at from rewards_ledger where address = $1 order by created_at desc, id desc limit 20',
    [address],
  );
  const activeRecently = account.last_active_day === today || account.last_active_day === yesterday;
  const totals = await fillTotals(db, address);
  const stats: AchievementStats = {
    fillCount: totals.fills,
    distinctMarkets: totals.markets,
    distinctAssetClasses: totals.classes,
    makerFills: totals.makers,
    lifetimeVolumeUsd: totals.volume,
    bestStreak: account.best_streak,
    referrals: await tradingReferrals(db, address),
  };
  const [{ aheadAll }] = await db.query<{ aheadAll: number }>(
    'select count(*)::int as "aheadAll" from rewards_accounts where lifetime_points > $1',
    [account.lifetime_points],
  );

  return {
    address,
    referralCode: account.referral_code,
    joinedAt: new Date(account.joined_at).toISOString(),
    lifetimePoints: account.lifetime_points,
    lifetimeVolumeUsd: account.lifetime_volume_usd,
    tier: tierFor(account.lifetime_points),
    season: {
      id: season.id,
      start: season.start,
      end: season.end,
      points: seasonPoints,
      rank: seasonPoints > 0 ? ahead + 1 : null,
      participants,
    },
    lifetimeRank: account.lifetime_points > 0 ? aheadAll + 1 : null,
    streak: { current: activeRecently ? account.current_streak : 0, best: account.best_streak },
    stats,
    achievements: ACHIEVEMENTS.map((a) => ({
      id: a.id,
      title: a.title,
      description: a.description,
      points: a.points,
      unlockedAt: unlocked.get(a.id) ?? null,
      target: a.target,
      ...achievementProgress(a, stats),
    })),
    quests: dailyQuests(today).map((q) => ({
      id: q.id,
      title: q.title,
      points: q.points,
      target: q.target,
      ...questProgress(q, todayStats),
    })),
    referrals: { count: refs.count, points: roundPoints(refPts.points) },
    recent: recent.map((r) => ({ kind: r.kind, label: r.label, points: r.points, createdAt: new Date(r.created_at).toISOString() })),
  };
}

export interface LeaderboardRow {
  rank: number;
  /** Shortened (`0x1234…abcd`) — the board is public. */
  address: string;
  points: number;
  tier: string;
}

export async function getLeaderboard(
  db: Db,
  scope: 'season' | 'all',
  now: number,
  limit = 100,
): Promise<{ scope: 'season' | 'all'; season: string; rows: LeaderboardRow[] }> {
  const season = seasonFor(now).id;
  const rows = scope === 'season'
    ? await db.query<{ address: string; points: number; lifetime: number }>(
      `select t.address, t.points, a.lifetime_points as lifetime from rewards_season_totals t
       join rewards_accounts a on a.address = t.address
       where t.season = $1 and t.points > 0 order by t.points desc, t.address limit $2`,
      [season, limit],
    )
    : await db.query<{ address: string; points: number; lifetime: number }>(
      `select address, lifetime_points as points, lifetime_points as lifetime from rewards_accounts
       where lifetime_points > 0 order by lifetime_points desc, address limit $1`,
      [limit],
    );
  return {
    scope,
    season,
    rows: rows.map((r, i) => ({
      rank: i + 1,
      address: shortAddress(r.address),
      points: r.points,
      tier: TIERS.find((t) => t.id === tierFor(r.lifetime).tier)!.label,
    })),
  };
}

/**
 * Correct an account's points: the only sanctioned way to change a balance
 * after the fact. Appends an 'adjustment' ledger row (positive or negative)
 * and refreshes the cached totals in the same transaction. `refId` must be
 * unique per correction, so retrying the same correction is a no-op.
 * Returns false when that correction was already recorded.
 */
export async function adjustPoints(
  db: Db,
  input: { address: string; points: number; refId: string; reason: string; now?: number },
): Promise<boolean> {
  const address = normalizeAddress(input.address);
  const points = roundPoints(input.points);
  if (!Number.isFinite(points) || points === 0) throw new RewardsError('invalid_adjustment', 400);
  if (!input.reason.trim()) throw new RewardsError('reason_required', 400);
  const season = seasonFor(input.now ?? Date.now()).id;
  return db.tx(async (tx) => {
    if (!(await getAccount(tx, address))) throw new RewardsError('not_joined', 404);
    const rows = await tx.query(
      `insert into rewards_ledger (address, season, kind, ref_id, points, label)
       values ($1, $2, 'adjustment', $3, $4, $5) on conflict (ref_id) do nothing returning id`,
      [address, season, `adj:${input.refId}`, points, input.reason.trim().slice(0, 200)]);
    if (!rows.length) return false;
    await refreshTotals(tx, address, [season]);
    return true;
  });
}

/** Delete every server-side rewards row for an address, leaving an anonymous erasure record. */
export async function leaveRewards(db: Db, rawAddress: string): Promise<void> {
  await eraseRewardsAccount(db, normalizeAddress(rawAddress), 'left_rewards');
}
