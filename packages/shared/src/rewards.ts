/**
 * PerpsX points & rewards rules. Pure functions only — the server scores with
 * these and the client renders progress with the same numbers, so the two can
 * never disagree about what a fill is worth.
 *
 * Points have no cash value. They are not a token, security or claim on
 * PerpsX, and the rules here may change between seasons.
 */

export type RewardsTier = 'bronze' | 'silver' | 'gold' | 'platinum' | 'diamond';

export const REWARDS_CONFIG = {
  /** Notional (USD) per volume point. */
  usdPerPoint: 100,
  /** Makers add liquidity; reward it slightly more than taking it. */
  makerMultiplier: 1.25,
  /** Volume points one address can earn per UTC day, after multipliers. */
  dailyVolumeCap: 5_000,
  /** Fills older than this are not accepted for scoring. */
  maxFillAgeMs: 7 * 24 * 60 * 60 * 1000,
  /** Largest batch the ingest route accepts. */
  maxBatch: 200,
  /** Share of a referee's volume points credited to their referrer. */
  referralShare: 0.1,
  /** One-off bonus a referred trader earns after this much volume. */
  welcomeBonus: 100,
  welcomeBonusVolumeUsd: 500,
  /** Streak bonus starts on this day of a streak. */
  streakBonusFromDay: 3,
  streakBonusPerDay: 10,
  streakBonusCap: 100,
} as const;

export const TIERS: ReadonlyArray<{ id: RewardsTier; label: string; minPoints: number; multiplier: number }> = [
  { id: 'bronze', label: 'Bronze', minPoints: 0, multiplier: 1 },
  { id: 'silver', label: 'Silver', minPoints: 1_000, multiplier: 1.05 },
  { id: 'gold', label: 'Gold', minPoints: 5_000, multiplier: 1.1 },
  { id: 'platinum', label: 'Platinum', minPoints: 20_000, multiplier: 1.15 },
  { id: 'diamond', label: 'Diamond', minPoints: 75_000, multiplier: 1.2 },
];

/** Round to cents of a point; avoids float dust accumulating in totals. */
export function roundPoints(n: number): number {
  return Math.round(n * 100) / 100;
}

export interface TierProgress {
  tier: RewardsTier;
  label: string;
  multiplier: number;
  next: { tier: RewardsTier; label: string; minPoints: number } | null;
  /** 0..1 progress from the current tier floor to the next tier. 1 at the top tier. */
  progress: number;
  pointsToNext: number;
}

export function tierFor(lifetimePoints: number): TierProgress {
  const pts = Math.max(0, lifetimePoints);
  let idx = 0;
  for (let i = 0; i < TIERS.length; i++) if (pts >= TIERS[i].minPoints) idx = i;
  const cur = TIERS[idx];
  const next = TIERS[idx + 1] ?? null;
  if (!next) {
    return { tier: cur.id, label: cur.label, multiplier: cur.multiplier, next: null, progress: 1, pointsToNext: 0 };
  }
  const span = next.minPoints - cur.minPoints;
  return {
    tier: cur.id,
    label: cur.label,
    multiplier: cur.multiplier,
    next: { tier: next.id, label: next.label, minPoints: next.minPoints },
    progress: Math.min(1, (pts - cur.minPoints) / span),
    pointsToNext: roundPoints(next.minPoints - pts),
  };
}

export interface ScorableFill {
  price: number;
  quantity: number;
  isMaker: boolean;
  isLiquidation?: boolean;
  isSettlement?: boolean;
}

export function fillNotional(fill: Pick<ScorableFill, 'price' | 'quantity'>): number {
  if (!Number.isFinite(fill.price) || !Number.isFinite(fill.quantity)) return 0;
  return Math.abs(fill.price * fill.quantity);
}

/**
 * Uncapped volume points for one fill. Liquidations and settlements are not
 * trading decisions, so they earn nothing.
 */
export function volumePoints(fill: ScorableFill, tierMultiplier = 1): number {
  if (fill.isLiquidation || fill.isSettlement) return 0;
  const base = fillNotional(fill) / REWARDS_CONFIG.usdPerPoint;
  const maker = fill.isMaker ? REWARDS_CONFIG.makerMultiplier : 1;
  return roundPoints(base * maker * tierMultiplier);
}

/** Points that still fit under today's cap. */
export function applyDailyCap(earnedToday: number, raw: number): number {
  const room = Math.max(0, REWARDS_CONFIG.dailyVolumeCap - earnedToday);
  return roundPoints(Math.min(Math.max(0, raw), room));
}

/** UTC calendar day, `YYYY-MM-DD`. */
export function utcDay(ts: number | Date): string {
  return new Date(ts).toISOString().slice(0, 10);
}

function dayNumber(day: string): number {
  return Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
}

export interface Season {
  /** ISO week id, e.g. `2026-W41`. */
  id: string;
  start: number;
  end: number;
}

/** Weekly seasons aligned to ISO weeks (Monday 00:00 UTC). */
export function seasonFor(ts: number | Date): Season {
  const d = new Date(ts);
  const day = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const weekday = (new Date(day).getUTCDay() + 6) % 7; // Monday = 0
  const start = day - weekday * 86_400_000;
  // ISO year is the year of this week's Thursday.
  const thursday = new Date(start + 3 * 86_400_000);
  const isoYear = thursday.getUTCFullYear();
  const jan4 = Date.UTC(isoYear, 0, 4);
  const jan4Weekday = (new Date(jan4).getUTCDay() + 6) % 7;
  const week1Start = jan4 - jan4Weekday * 86_400_000;
  const week = Math.round((start - week1Start) / (7 * 86_400_000)) + 1;
  return { id: `${isoYear}-W${String(week).padStart(2, '0')}`, start, end: start + 7 * 86_400_000 };
}

/**
 * Current and best streak of consecutive UTC days with at least one fill.
 * The current streak survives until the end of the day after the last active
 * day, so a trader is not shown a broken streak before they had a chance today.
 */
export function streakFrom(activeDays: Iterable<string>, today: string): { current: number; best: number } {
  const days = [...new Set(activeDays)].map(dayNumber).sort((a, b) => a - b);
  if (days.length === 0) return { current: 0, best: 0 };
  let best = 1;
  let run = 1;
  for (let i = 1; i < days.length; i++) {
    run = days[i] === days[i - 1] + 1 ? run + 1 : 1;
    best = Math.max(best, run);
  }
  const gap = dayNumber(today) - days[days.length - 1];
  return { current: gap <= 1 ? run : 0, best };
}

export function streakBonus(currentStreak: number): number {
  if (currentStreak < REWARDS_CONFIG.streakBonusFromDay) return 0;
  return Math.min(REWARDS_CONFIG.streakBonusCap, currentStreak * REWARDS_CONFIG.streakBonusPerDay);
}

export interface AchievementStats {
  fillCount: number;
  distinctMarkets: number;
  distinctAssetClasses: number;
  makerFills: number;
  lifetimeVolumeUsd: number;
  bestStreak: number;
  referrals: number;
}

export interface AchievementDef {
  id: string;
  title: string;
  description: string;
  points: number;
  /** The stat that drives this achievement and the value that unlocks it. */
  metric: keyof AchievementStats;
  target: number;
  isUnlocked: (s: AchievementStats) => boolean;
}

function achievement(def: Omit<AchievementDef, 'isUnlocked'>): AchievementDef {
  return { ...def, isUnlocked: (s) => s[def.metric] >= def.target };
}

export const ACHIEVEMENTS: readonly AchievementDef[] = [
  achievement({ id: 'first-trade', title: 'First fill', description: 'Complete your first trade.', points: 50, metric: 'fillCount', target: 1 }),
  achievement({ id: 'ten-fills', title: 'Warming up', description: 'Reach 10 fills.', points: 100, metric: 'fillCount', target: 10 }),
  achievement({ id: 'hundred-fills', title: 'Tape reader', description: 'Reach 100 fills.', points: 500, metric: 'fillCount', target: 100 }),
  achievement({ id: 'five-markets', title: 'Market hopper', description: 'Trade 5 different markets.', points: 150, metric: 'distinctMarkets', target: 5 }),
  achievement({ id: 'three-classes', title: 'Cross-asset', description: 'Trade 3 asset classes.', points: 200, metric: 'distinctAssetClasses', target: 3 }),
  achievement({ id: 'first-maker', title: 'Liquidity provider', description: 'Get a maker fill on a resting order.', points: 75, metric: 'makerFills', target: 1 }),
  achievement({ id: 'volume-10k', title: '$10k club', description: 'Trade $10,000 in lifetime volume.', points: 250, metric: 'lifetimeVolumeUsd', target: 10_000 }),
  achievement({ id: 'volume-100k', title: '$100k club', description: 'Trade $100,000 in lifetime volume.', points: 1_000, metric: 'lifetimeVolumeUsd', target: 100_000 }),
  achievement({ id: 'streak-7', title: 'On a roll', description: 'Trade 7 days in a row.', points: 300, metric: 'bestStreak', target: 7 }),
  achievement({ id: 'streak-30', title: 'Iron hands', description: 'Trade 30 days in a row.', points: 1_500, metric: 'bestStreak', target: 30 }),
  achievement({ id: 'first-referral', title: 'Recruiter', description: 'Refer a trader who joins rewards and makes a trade.', points: 100, metric: 'referrals', target: 1 }),
];

/** 0..1 progress toward an achievement, for progress bars on locked badges. */
export function achievementProgress(def: Pick<AchievementDef, 'metric' | 'target'>, stats: AchievementStats): { value: number; progress: number } {
  const value = stats[def.metric];
  return { value, progress: Math.max(0, Math.min(1, value / def.target)) };
}

export function evaluateAchievements(stats: AchievementStats, alreadyUnlocked: Iterable<string>): AchievementDef[] {
  const have = new Set(alreadyUnlocked);
  return ACHIEVEMENTS.filter((a) => !have.has(a.id) && a.isUnlocked(stats));
}

export interface DayStats {
  fills: number;
  distinctMarkets: number;
  makerFills: number;
  volumeUsd: number;
}

export interface QuestDef {
  id: string;
  title: string;
  points: number;
  target: number;
  metric: keyof DayStats;
}

export const QUEST_POOL: readonly QuestDef[] = [
  { id: 'fills-3', title: 'Make 3 trades', points: 30, target: 3, metric: 'fills' },
  { id: 'markets-2', title: 'Trade 2 different markets', points: 40, target: 2, metric: 'distinctMarkets' },
  { id: 'maker-1', title: 'Get a maker fill', points: 50, target: 1, metric: 'makerFills' },
  { id: 'volume-1k', title: 'Trade $1,000 in volume', points: 40, target: 1_000, metric: 'volumeUsd' },
  { id: 'volume-5k', title: 'Trade $5,000 in volume', points: 80, target: 5_000, metric: 'volumeUsd' },
  { id: 'markets-3', title: 'Trade 3 different markets', points: 60, target: 3, metric: 'distinctMarkets' },
];

function hashString(s: string): number {
  // FNV-1a; stable across runtimes so client and server agree on today's quests.
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/** Three distinct quests for a UTC day, same for everyone. */
export function dailyQuests(day: string, count = 3): QuestDef[] {
  const pool = [...QUEST_POOL];
  const picked: QuestDef[] = [];
  let seed = hashString(`perpsx-quests:${day}`);
  while (picked.length < count && pool.length > 0) {
    const i = seed % pool.length;
    picked.push(pool.splice(i, 1)[0]);
    seed = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) >>> 0;
  }
  return picked;
}

export function questProgress(quest: QuestDef, stats: DayStats): { value: number; complete: boolean } {
  const value = stats[quest.metric];
  return { value, complete: value >= quest.target };
}

/** Points an order would earn if it filled in full now (before the daily cap). */
export function estimateOrderPoints(notionalUsd: number, isMaker: boolean, tierMultiplier = 1): number {
  return volumePoints({ price: notionalUsd, quantity: 1, isMaker }, tierMultiplier);
}

export function referralCredit(refereeVolumePoints: number): number {
  return roundPoints(Math.max(0, refereeVolumePoints) * REWARDS_CONFIG.referralShare);
}

/** Short, unambiguous referral code (no 0/O/1/I). */
export function makeReferralCode(random: () => number = Math.random, length = 7): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < length; i++) out += alphabet[Math.floor(random() * alphabet.length)];
  return out;
}

export function isReferralCode(code: unknown): code is string {
  return typeof code === 'string' && /^[A-HJ-NP-Z2-9]{7}$/.test(code);
}
