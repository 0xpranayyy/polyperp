import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { REWARDS_CONFIG, utcDay } from '@polyperp/shared';
import { createTestDb, resetTestDb } from '@/test/pglite-db';
import type { Db } from './db';
import { RewardsError, getLeaderboard, getProfile, ingestFills, joinRewards, leaveRewards } from './service';
import { verifyAgainstTape, type ClaimedFill, type PublicTrade, type TradeVerifier } from './verify';

const NOW = Date.UTC(2026, 9, 9, 12, 0, 0);
const A = '0x' + 'a'.repeat(40);
const B = '0x' + 'b'.repeat(40);
const C = '0x' + 'c'.repeat(40);

/** Public tape keyed by trade id; the fake fetcher honours the time window like the real API. */
function makeVerifier(tape: PublicTrade[], opts: { failFetch?: boolean } = {}): TradeVerifier & { calls: number } {
  const v = {
    calls: 0,
    // Test-only verifier stands in for an independently ownership-verified source.
    ownershipVerified: true,
    verify: (fills: ClaimedFill[]) =>
      verifyAgainstTape(fills, async (_id, start, end) => {
        v.calls++;
        if (opts.failFetch) throw new Error('down');
        return { trades: tape.filter((t) => t.timestamp >= start && t.timestamp <= end), complete: true };
      }),
    assetClass: async (id: number) => (id === 1 ? 'crypto' : id === 2 ? 'equity' : 'index'),
  } satisfies TradeVerifier & { calls: number };
  return v;
}

let seq = 1000;
function trade(price: number, quantity: number, timestamp = NOW - 60_000, instrumentId = 1) {
  const tradeId = String(seq++);
  const tape: PublicTrade = { tradeId, price, quantity, timestamp };
  const claim = (side: 'buy' | 'sell' = 'buy', isMaker = false) => ({
    tradeId, instrumentId, side, price, quantity, timestamp, isMaker,
  });
  return { tape, claim };
}

let db: Db;
// One database for the file, emptied before each test.
beforeAll(async () => {
  db = await createTestDb();
}, 60_000);
beforeEach(async () => {
  await resetTestDb(db);
});

describe('joinRewards', () => {
  it('creates an account once and is idempotent', async () => {
    const first = await joinRewards(db, { address: A, now: NOW });
    const again = await joinRewards(db, { address: A.toUpperCase().replace('0X', '0x'), now: NOW });
    expect(first.created).toBe(true);
    expect(again).toEqual({ created: false, referralCode: first.referralCode, referralResult: 'already_joined' });
  });

  it('handles two simultaneous joins for the same wallet idempotently', async () => {
    const results = await Promise.all([
      joinRewards(db, { address: A, now: NOW }),
      joinRewards(db, { address: A, now: NOW }),
    ]);
    expect(results.filter((r) => r.created)).toHaveLength(1);
    expect(results[0].referralCode).toBe(results[1].referralCode);
    const profile = await getProfile(db, A, NOW);
    expect(profile?.referralCode).toBe(results[0].referralCode);
  });

  it('binds a valid referral, never a self-referral, and unlocks the referrer badge', async () => {
    const { referralCode } = await joinRewards(db, { address: A, now: NOW });
    expect(await joinRewards(db, { address: B, referralCode, now: NOW })).toMatchObject({ created: true, referralResult: 'applied' });
    const badge = async () => (await getProfile(db, A, NOW))!.achievements.find((a) => a.id === 'first-referral')!;
    expect((await getProfile(db, A, NOW))!.referrals.count).toBe(1);
    // A join alone costs only a signature, so it earns nothing until the referee trades.
    expect((await badge()).unlockedAt).toBeNull();
    expect((await getProfile(db, A, NOW))!.lifetimePoints).toBe(0);
    const t = trade(100, 1);
    await ingestFills(db, { address: B, fills: [t.claim()], now: NOW, verifier: makeVerifier([t.tape]) });
    expect((await badge()).unlockedAt).not.toBeNull();

    // Rejoining with your own code is ignored.
    await leaveRewards(db, A);
    const { referralCode: codeC } = await joinRewards(db, { address: C, now: NOW });
    expect(await joinRewards(db, { address: A, referralCode: codeC, now: NOW })).toMatchObject({ created: true, referralResult: 'applied' });
    expect((await getProfile(db, C, NOW))!.referrals.count).toBe(1);
  });

  it('does not attribute malformed, unknown, or self referral codes and reports the result', async () => {
    const { referralCode } = await joinRewards(db, { address: A, now: NOW });
    expect(await joinRewards(db, { address: B, referralCode: 'NOT-A-VALID-CODE', now: NOW })).toMatchObject({ referralResult: 'invalid' });
    expect(await joinRewards(db, { address: C, referralCode: 'ABCDEFG', now: NOW })).toMatchObject({ referralResult: 'invalid' });
    expect(await joinRewards(db, { address: A, referralCode, now: NOW })).toMatchObject({ created: false, referralResult: 'already_joined' });

    expect((await getProfile(db, A, NOW))!.referrals.count).toBe(0);
  });
});

describe('ingestFills', () => {
  it('fails closed when a verifier cannot prove wallet ownership', async () => {
    await joinRewards(db, { address: A, now: NOW });
    const t = trade(100, 1);
    const verifier = { ...makeVerifier([t.tape]), ownershipVerified: false };
    await expect(ingestFills(db, { address: A, fills: [t.claim()], now: NOW, verifier }))
      .rejects.toMatchObject({ code: 'fill_ownership_unverified', status: 503 });
    expect((await getProfile(db, A, NOW))!.lifetimePoints).toBe(0);
    const rows = await db.query('select 1 from rewards_fills where address = $1', [A]);
    expect(rows).toHaveLength(0);
  });

  it('rejects callers who have not joined', async () => {
    await expect(ingestFills(db, { address: A, fills: [], now: NOW, verifier: makeVerifier([]) }))
      .rejects.toMatchObject({ code: 'not_joined', status: 403 });
  });

  it('accepts a fill that matches the public tape and awards volume points', async () => {
    await joinRewards(db, { address: A, now: NOW });
    const t = trade(50_000, 0.1); // $5,000 notional → 50 pts
    const res = await ingestFills(db, { address: A, fills: [t.claim()], now: NOW, verifier: makeVerifier([t.tape]) });
    expect(res.accepted).toBe(1);
    expect(res.rejected).toEqual([]);
    // 50 volume + first-trade achievement (50); the quests depend on the day.
    const profile = (await getProfile(db, A, NOW))!;
    expect(profile.lifetimePoints).toBe(res.lifetimePoints);
    expect(res.newAchievements.map((a) => a.id)).toContain('first-trade');
    expect(res.awarded).toBeGreaterThanOrEqual(100);
    expect(profile.season.rank).toBe(1);
  });

  it('rejects mismatched price, mismatched quantity, unknown trades and bad timestamps', async () => {
    await joinRewards(db, { address: A, now: NOW });
    const t1 = trade(100, 1);
    const t2 = trade(100, 1);
    const fake = trade(100, 1);
    const verifier = makeVerifier([t1.tape, t2.tape]);
    const fills = [
      { ...t1.claim(), price: 101 },
      { ...t2.claim(), quantity: 2 },
      fake.claim(),
      { ...trade(100, 1, NOW + 5 * 60_000).claim() },
      { ...trade(100, 1, NOW - REWARDS_CONFIG.maxFillAgeMs - 1).claim() },
      { tradeId: 'x', side: 'buy' },
    ];
    const res = await ingestFills(db, { address: A, fills, now: NOW, verifier });
    expect(res.accepted).toBe(0);
    expect(res.rejected.map((r) => r.reason).sort()).toEqual(
      ['future', 'invalid', 'price_mismatch', 'quantity_mismatch', 'too_old', 'trade_not_found'].sort(),
    );
  });

  it('lets each side of a trade be claimed once and blocks self-matching', async () => {
    await joinRewards(db, { address: A, now: NOW });
    await joinRewards(db, { address: B, now: NOW });
    const t = trade(100, 1);
    const verifier = makeVerifier([t.tape]);

    await ingestFills(db, { address: A, fills: [t.claim('buy')], now: NOW, verifier });
    const again = await ingestFills(db, { address: A, fills: [t.claim('buy')], now: NOW, verifier });
    expect(again.rejected[0].reason).toBe('duplicate');

    const other = await ingestFills(db, { address: B, fills: [t.claim('buy')], now: NOW, verifier });
    expect(other.rejected[0].reason).toBe('claimed');

    const selfMatch = await ingestFills(db, { address: A, fills: [t.claim('sell', true)], now: NOW, verifier });
    expect(selfMatch.rejected[0].reason).toBe('self_match');

    const counterparty = await ingestFills(db, { address: B, fills: [t.claim('sell', true)], now: NOW, verifier });
    expect(counterparty.accepted).toBe(1);
  });

  it('enforces the daily volume cap', async () => {
    await joinRewards(db, { address: A, now: NOW });
    // $400k + $400k notional = 8,000 raw points, above the 5,000 cap.
    const t1 = trade(100_000, 4, NOW - 120_000);
    const t2 = trade(100_000, 4, NOW - 60_000);
    await ingestFills(db, { address: A, fills: [t1.claim(), t2.claim()], now: NOW, verifier: makeVerifier([t1.tape, t2.tape]) });
    const [{ pts }] = await db.query<{ pts: number }>(
      `select sum(points)::float8 as pts from rewards_ledger where address = $1 and kind = 'volume'`, [A],
    );
    expect(pts).toBe(REWARDS_CONFIG.dailyVolumeCap);
  });

  it('skips liquidations and settlements', async () => {
    await joinRewards(db, { address: A, now: NOW });
    const t = trade(100, 1);
    const res = await ingestFills(db, {
      address: A, fills: [{ ...t.claim(), isLiquidation: true }], now: NOW, verifier: makeVerifier([t.tape]),
    });
    expect(res.rejected[0].reason).toBe('not_scored');
  });

  it('defers fills when the public tape is unavailable instead of rejecting them', async () => {
    await joinRewards(db, { address: A, now: NOW });
    const t = trade(100, 1);
    const res = await ingestFills(db, { address: A, fills: [t.claim()], now: NOW, verifier: makeVerifier([t.tape], { failFetch: true }) });
    expect(res.accepted).toBe(0);
    expect(res.deferred).toEqual([{ tradeId: t.tape.tradeId, side: 'buy' }]);
  });

  it('rate limits ingest calls per address', async () => {
    await joinRewards(db, { address: A, now: NOW });
    const v = makeVerifier([]);
    for (let i = 0; i < 6; i++) await ingestFills(db, { address: A, fills: [], now: NOW, verifier: v });
    await expect(ingestFills(db, { address: A, fills: [], now: NOW, verifier: v })).rejects.toBeInstanceOf(RewardsError);
    // A minute later the window resets.
    await expect(ingestFills(db, { address: A, fills: [], now: NOW + 61_000, verifier: v })).resolves.toBeTruthy();
  });

  it('credits the referrer and pays the welcome bonus once', async () => {
    const { referralCode } = await joinRewards(db, { address: A, now: NOW });
    await joinRewards(db, { address: B, referralCode, now: NOW });
    const t = trade(1_000, 1); // $1,000 → 10 pts, above the $500 welcome threshold
    await ingestFills(db, { address: B, fills: [t.claim()], now: NOW, verifier: makeVerifier([t.tape]) });

    const ledger = await db.query<{ address: string; kind: string; points: number }>(
      `select address, kind, points from rewards_ledger where kind in ('referral', 'welcome') order by kind`,
    );
    expect(ledger).toEqual([
      { address: A, kind: 'referral', points: 1 },
      { address: B, kind: 'welcome', points: REWARDS_CONFIG.welcomeBonus },
    ]);
  });

  it('builds streaks across days and unlocks multi-market achievements', async () => {
    await joinRewards(db, { address: A, now: NOW });
    const day = 86_400_000;
    const ts = [NOW - 2 * day, NOW - day, NOW - 60_000];
    const trades = ts.map((t, i) => trade(100, 1, t, i + 1));
    const res = await ingestFills(db, {
      address: A, fills: trades.map((t) => t.claim()), now: NOW, verifier: makeVerifier(trades.map((t) => t.tape)),
    });
    expect(res.accepted).toBe(3);
    const profile = (await getProfile(db, A, NOW))!;
    expect(profile.streak).toEqual({ current: 3, best: 3 });
    const streakRows = await db.query<{ points: number }>(`select points from rewards_ledger where kind = 'streak'`);
    expect(streakRows.map((r) => r.points)).toEqual([30]);
    expect(profile.achievements.find((a) => a.id === 'three-classes')!.unlockedAt).not.toBeNull();
    expect(profile.stats).toMatchObject({ fillCount: 3, distinctMarkets: 3, bestStreak: 3 });
    expect(profile.achievements.find((a) => a.id === 'ten-fills')).toMatchObject({ value: 3, target: 10, progress: 0.3 });
    expect(profile.lifetimeRank).toBe(1);
    expect(profile.quests).toHaveLength(3);
    expect(utcDay(NOW)).toBe('2026-10-09');
  });
});

describe('leaderboard and leaving', () => {
  it('ranks by season points, truncates addresses, and forgets leavers', async () => {
    await joinRewards(db, { address: A, now: NOW });
    await joinRewards(db, { address: B, now: NOW });
    const small = trade(100, 1);
    const big = trade(10_000, 1);
    await ingestFills(db, { address: A, fills: [small.claim()], now: NOW, verifier: makeVerifier([small.tape]) });
    await ingestFills(db, { address: B, fills: [big.claim()], now: NOW, verifier: makeVerifier([big.tape]) });

    const board = await getLeaderboard(db, 'season', NOW);
    expect(board.rows.map((r) => r.address)).toEqual(['0xbbbb…bbbb', '0xaaaa…aaaa']);
    expect(board.rows.map((r) => r.rank)).toEqual([1, 2]);

    await leaveRewards(db, B);
    const after = await getLeaderboard(db, 'all', NOW);
    expect(after.rows).toHaveLength(1);
    expect(await getProfile(db, B, NOW)).toBeNull();
  });
});
