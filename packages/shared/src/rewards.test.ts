import { describe, expect, it } from 'vitest';
import {
  ACHIEVEMENTS,
  REWARDS_CONFIG,
  achievementProgress,
  estimateOrderPoints,
  applyDailyCap,
  dailyQuests,
  evaluateAchievements,
  isReferralCode,
  makeReferralCode,
  questProgress,
  referralCredit,
  seasonFor,
  streakBonus,
  streakFrom,
  tierFor,
  utcDay,
  volumePoints,
} from './rewards';

describe('volumePoints', () => {
  it('awards 1 point per $100 notional for a taker', () => {
    expect(volumePoints({ price: 50_000, quantity: 0.02, isMaker: false })).toBe(10);
  });

  it('applies the maker and tier multipliers', () => {
    expect(volumePoints({ price: 100, quantity: 10, isMaker: true })).toBe(12.5);
    expect(volumePoints({ price: 100, quantity: 10, isMaker: false }, 1.2)).toBe(12);
  });

  it('gives nothing for liquidations, settlements, or junk numbers', () => {
    expect(volumePoints({ price: 100, quantity: 10, isMaker: false, isLiquidation: true })).toBe(0);
    expect(volumePoints({ price: 100, quantity: 10, isMaker: false, isSettlement: true })).toBe(0);
    expect(volumePoints({ price: Number.NaN, quantity: 10, isMaker: false })).toBe(0);
  });

  it('treats short-side negative quantity as positive volume', () => {
    expect(volumePoints({ price: 100, quantity: -10, isMaker: false })).toBe(10);
  });
});

describe('estimateOrderPoints', () => {
  it('matches volume points for the same notional', () => {
    expect(estimateOrderPoints(5_000, false)).toBe(50);
    expect(estimateOrderPoints(5_000, true, 1.2)).toBe(75);
  });
});

describe('applyDailyCap', () => {
  it('passes points through under the cap', () => {
    expect(applyDailyCap(0, 120)).toBe(120);
  });

  it('truncates at the cap and never goes negative', () => {
    const cap = REWARDS_CONFIG.dailyVolumeCap;
    expect(applyDailyCap(cap - 10, 50)).toBe(10);
    expect(applyDailyCap(cap, 50)).toBe(0);
    expect(applyDailyCap(cap + 100, 50)).toBe(0);
    expect(applyDailyCap(0, -5)).toBe(0);
  });
});

describe('tierFor', () => {
  it('starts at Bronze with progress toward Silver', () => {
    const t = tierFor(500);
    expect(t.tier).toBe('bronze');
    expect(t.next?.tier).toBe('silver');
    expect(t.progress).toBe(0.5);
    expect(t.pointsToNext).toBe(500);
  });

  it('moves up exactly at the threshold', () => {
    expect(tierFor(999.99).tier).toBe('bronze');
    expect(tierFor(1_000).tier).toBe('silver');
    expect(tierFor(75_000).tier).toBe('diamond');
  });

  it('caps progress at the top tier', () => {
    const t = tierFor(1_000_000);
    expect(t.next).toBeNull();
    expect(t.progress).toBe(1);
    expect(t.pointsToNext).toBe(0);
  });
});

describe('seasonFor', () => {
  it('starts weeks on Monday 00:00 UTC', () => {
    // Friday 9 Oct 2026 → week of Monday 5 Oct.
    const s = seasonFor(Date.UTC(2026, 9, 9, 15));
    expect(new Date(s.start).toISOString()).toBe('2026-10-05T00:00:00.000Z');
    expect(s.end - s.start).toBe(7 * 86_400_000);
    expect(s.id).toBe('2026-W41');
  });

  it('rolls over at the Sunday/Monday boundary', () => {
    expect(seasonFor(Date.UTC(2026, 9, 11, 23, 59, 59)).id).toBe('2026-W41');
    expect(seasonFor(Date.UTC(2026, 9, 12, 0, 0, 0)).id).toBe('2026-W42');
  });

  it('uses the ISO year around new year', () => {
    // 1 Jan 2027 is a Friday and belongs to ISO week 53 of 2026.
    expect(seasonFor(Date.UTC(2027, 0, 1)).id).toBe('2026-W53');
    expect(seasonFor(Date.UTC(2027, 0, 4)).id).toBe('2027-W01');
  });
});

describe('streakFrom', () => {
  it('counts consecutive UTC days', () => {
    expect(streakFrom(['2026-10-07', '2026-10-08', '2026-10-09'], '2026-10-09')).toEqual({ current: 3, best: 3 });
  });

  it('keeps the streak alive until the day after the last fill', () => {
    expect(streakFrom(['2026-10-07', '2026-10-08'], '2026-10-09').current).toBe(2);
    expect(streakFrom(['2026-10-07', '2026-10-08'], '2026-10-10').current).toBe(0);
  });

  it('tracks the best run separately and ignores duplicates/order', () => {
    const days = ['2026-10-09', '2026-10-01', '2026-10-02', '2026-10-03', '2026-10-03', '2026-10-08'];
    expect(streakFrom(days, '2026-10-09')).toEqual({ current: 2, best: 3 });
  });

  it('crosses month boundaries', () => {
    expect(streakFrom(['2026-09-30', '2026-10-01'], '2026-10-01').current).toBe(2);
  });

  it('is zero with no activity', () => {
    expect(streakFrom([], '2026-10-09')).toEqual({ current: 0, best: 0 });
  });
});

describe('streakBonus', () => {
  it('starts on day 3 and caps', () => {
    expect(streakBonus(2)).toBe(0);
    expect(streakBonus(3)).toBe(30);
    expect(streakBonus(50)).toBe(REWARDS_CONFIG.streakBonusCap);
  });
});

describe('evaluateAchievements', () => {
  const base = { fillCount: 0, distinctMarkets: 0, distinctAssetClasses: 0, makerFills: 0, lifetimeVolumeUsd: 0, bestStreak: 0, referrals: 0 };

  it('unlocks only newly earned achievements', () => {
    const stats = { ...base, fillCount: 12, makerFills: 1 };
    const ids = evaluateAchievements(stats, ['first-trade']).map((a) => a.id);
    expect(ids).toEqual(['ten-fills', 'first-maker']);
  });

  it('reports clamped progress toward a locked achievement', () => {
    const hundred = ACHIEVEMENTS.find((a) => a.id === 'hundred-fills')!;
    expect(achievementProgress(hundred, { ...base, fillCount: 37 })).toEqual({ value: 37, progress: 0.37 });
    expect(achievementProgress(hundred, { ...base, fillCount: 250 }).progress).toBe(1);
  });

  it('has unique ids', () => {
    expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(ACHIEVEMENTS.length);
  });
});

describe('dailyQuests', () => {
  it('is deterministic per day and distinct within a day', () => {
    const a = dailyQuests('2026-10-09').map((q) => q.id);
    const b = dailyQuests('2026-10-09').map((q) => q.id);
    expect(a).toEqual(b);
    expect(new Set(a).size).toBe(3);
  });

  it('varies across days', () => {
    const sets = new Set(Array.from({ length: 14 }, (_, i) => dailyQuests(utcDay(Date.UTC(2026, 9, 1 + i))).map((q) => q.id).join(',')));
    expect(sets.size).toBeGreaterThan(1);
  });

  it('reports progress against the target', () => {
    const quest = dailyQuests('2026-10-09')[0];
    const stats = { fills: 0, distinctMarkets: 0, makerFills: 0, volumeUsd: 0 };
    expect(questProgress(quest, stats).complete).toBe(false);
    expect(questProgress(quest, { ...stats, [quest.metric]: quest.target }).complete).toBe(true);
  });
});

describe('referrals', () => {
  it('credits 10% of volume points', () => {
    expect(referralCredit(123.45)).toBe(12.35);
    expect(referralCredit(-5)).toBe(0);
  });

  it('generates codes that pass validation', () => {
    for (let i = 0; i < 50; i++) expect(isReferralCode(makeReferralCode())).toBe(true);
    expect(isReferralCode('ABC0EF1')).toBe(false);
    expect(isReferralCode('abcdefg')).toBe(false);
  });
});
