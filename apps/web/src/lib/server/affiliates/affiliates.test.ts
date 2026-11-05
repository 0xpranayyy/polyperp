import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { verifyMessage } from "viem";
import { beforeAll, describe, expect, it } from "vitest";
import { createTestDb } from "@/test/pglite-db";
import type { Db } from "../rewards/db";
import { migrateAffiliates } from "./schema";
import {
  claimReferral,
  fingerprint,
  onboard,
  verifyWallet,
  walletChallenge,
  partnerFor,
  recordRegistration,
  referralWalletChallenge,
  associateReferralWallet,
} from "./identity";
import { createKolCampaign, makeKolCookie } from "../kol-attribution";
import { ensureBetaUser } from "../beta/service";
import {
  ingestEvent,
  processEvents,
  reconcile,
  importReceipts,
  reconcileSettlement,
  detectAnomalies,
} from "./pipeline";
import { calculateRewards, transitionReward } from "./accounting";
import { operate } from "./operations";
import { report, referralDetail, dateRange } from "./analytics";

let db: Db, partner: number, link: number, campaign: number, user: string;
const operator = "0x" + "a".repeat(40),
  wallet = "0x" + "b".repeat(40),
  trader = "0x" + "c".repeat(40);
const now = Date.now(),
  touch = now - 10_000,
  registered = now - 5_000;
const event = (id: string, amount = "100.123456789012345678") => ({
  source: "test",
  sourceId: id,
  fingerprint: fingerprint(trader),
  kind: "fill" as const,
  asset: "pUSD",
  amount,
  fee: "1",
  builderFee: "0.123456789012345678",
  orderId: "order-1",
  market: "6",
  buy: true,
  occurredAt: new Date(now).toISOString(),
  evidence: { receipt: id },
});

describe("affiliate authoritative system", () => {
  beforeAll(async () => {
    process.env.REWARDS_JWT_SECRET = "affiliate-test-secret-0123456789abcdef";
    process.env.PERPS_BUILDER_TRADER_HASH_SECRET =
      "affiliate-hash-secret-0123456789abcdef";
    db = await createTestDb();
    await migrateAffiliates(db);
    await migrateAffiliates(db);
    const c = await createKolCampaign(
      db,
      {
        creatorName: "Creator",
        creatorSlug: "creator-test",
        campaignName: "Launch",
        platform: "x",
        linkCode: "creator50",
        linkLabel: "Main",
      },
      operator,
    );
    link = c.linkId;
    campaign = c.campaignId;
    partner = await onboard(db, operator, {
      creatorId: c.creatorId,
      wallet,
      kind: "kol",
    });
    const challenge = await walletChallenge(
      db,
      wallet,
      "https://perpsx.example",
    );
    await verifyWallet(db, wallet, challenge.nonce, "0x00", async () => true);
    await expect(
      verifyWallet(db, wallet, challenge.nonce, "0x00", async () => true),
    ).rejects.toThrow("challenge_expired");
    await operate(db, operator, {
      action: "status",
      partnerId: partner,
      status: "active",
    });
    user = await ensureBetaUser(db, "did:privy:new");
    await db.query("update beta_users set created_at=$2 where id=$1", [
      user,
      new Date(registered),
    ]);
  }, 60_000);
  it("verifies ownership separately from admin activation and limits access", async () => {
    expect(await partnerFor(db, wallet)).toBe(partner);
    await expect(partnerFor(db, trader)).rejects.toThrow(
      "affiliate_access_denied",
    );
    const c = await walletChallenge(db, wallet, "https://perpsx.example");
    await expect(
      verifyWallet(db, wallet, c.nonce, "0x00", async () => false),
    ).rejects.toThrow("signature_invalid");
  });
  it("rejects duplicate codes and existing platform identities", async () => {
    await expect(
      createKolCampaign(
        db,
        {
          creatorId: 1,
          campaignName: "duplicate",
          platform: "x",
          linkCode: "creator50",
          linkLabel: "dup",
        },
        operator,
      ),
    ).rejects.toThrow();
    const old = await ensureBetaUser(db, "did:privy:old");
    await db.query("update beta_users set created_at=$2 where id=$1", [
      old,
      new Date(touch - 1000),
    ]);
    expect(
      (
        await claimReferral(
          db,
          old,
          "0x" + "d".repeat(40),
          makeKolCookie(link, touch),
          now,
        )
      ).status,
    ).toBe("existing_user");
  });
  it("rejects partner wallets and creates one immutable relationship for a new user", async () => {
    expect(
      (await claimReferral(db, user, wallet, makeKolCookie(link, touch), now))
        .status,
    ).toBe("partner_wallet");
    expect(
      (await claimReferral(db, user, trader, makeKolCookie(link, touch), now))
        .status,
    ).toBe("verified");
    expect(
      (
        await claimReferral(
          db,
          user,
          "0x" + "e".repeat(40),
          makeKolCookie(link, touch),
          now,
        )
      ).status,
    ).toBe("duplicate_or_conflict");
    await expect(
      db.query("update affiliate_referrals set address=$1", [
        "0x" + "f".repeat(40),
      ]),
    ).rejects.toThrow("append-only");
  });
  it("projects partial fills exactly once, ignores cancelled orders as volume, preserves decimals", async () => {
    expect(await ingestEvent(db, event("one"))).toBe(true);
    expect(await ingestEvent(db, event("one"))).toBe(false);
    await expect(ingestEvent(db, event("one", "9"))).rejects.toThrow(
      "source_identity_payload_conflict",
    );
    await ingestEvent(db, event("two", "0.000000000000000001"));
    await ingestEvent(db, {
      ...event("cancelled", "0"),
      kind: "order",
      evidence: { status: "cancelled" },
    });
    expect((await processEvents(db)).processed).toBe(3);
    expect((await processEvents(db)).processed).toBe(0);
    const [r] = await db.query<{ v: string }>(
      "select sum(amount)::text as v from affiliate_activity where kind='fill'",
    );
    expect(r.v).toBe("100.123456789012345679");
    expect((await reconcile(db)).clean).toBe(true);
  });
  it("reports exact source-backed metrics and privacy-safe individual rows", async () => {
    await operate(db, operator, {
      action: "target",
      partnerId: partner,
      campaignId: campaign,
      metric: "volume",
      asset: "pUSD",
      target: "200",
      budget: "5",
      startsAt: new Date(touch).toISOString(),
      endsAt: new Date(now + 86400000).toISOString(),
    });
    const r = await report(db, partner, {
      from: new Date(touch).toISOString(),
      to: new Date(now + 1000).toISOString(),
    });
    expect(r.totals.find((t) => t.kind === "fill")).toMatchObject({
      amount: "100.123456789012345679",
      events: "2",
      filled_orders: "1",
    });
    expect(r.referrals[0]).not.toHaveProperty("address");
    expect(r.targets[0]).toMatchObject({
      actual: "100.123456789012345679",
      completed: false,
    });
  });
  it("calculates exact commission once and stops approval without collector reconciliation", async () => {
    await operate(db, operator, {
      action: "rule",
      partnerId: partner,
      kind: "revenue_share",
      asset: "pUSD",
      rateBps: 1500,
      startsAt: new Date(touch).toISOString(),
      endsAt: new Date(now + 86400000).toISOString(),
    });
    expect(await calculateRewards(db)).toBe(2);
    expect(await calculateRewards(db)).toBe(0);
    const [r] = await db.query<{ id: number; amount: string }>(
      "select id,amount::text from affiliate_rewards order by id limit 1",
    );
    expect(r.amount).toBe("0.018518518351851851");
    await expect(
      transitionReward(
        db,
        operator,
        r.id,
        "paid",
        "premature payment",
        "chain:12345",
      ),
    ).rejects.toThrow("invalid_reward_transition");
    await expect(
      transitionReward(db, operator, r.id, "eligible", "reviewed records"),
    ).rejects.toThrow("reconciliation_required");
  });
  it("recovers events arriving before attribution and tolerates out of order receipt sequence", async () => {
    const unowned = {
      ...event("unowned"),
      fingerprint: fingerprint("0x" + "1".repeat(40)),
    };
    await ingestEvent(db, unowned);
    expect((await processEvents(db)).waiting).toBe(1);
    const rows = await db.query(
      "select * from affiliate_events where source_id=$1",
      ["unowned"],
    );
    expect(rows).toHaveLength(1);
    const base = [fingerprint(trader), new Date(now)];
    for (const [id, seq] of [
      ["late", 5],
      ["earlier", 1],
    ])
      await db.query(
        `insert into perps_builder_earnings(earning_id,trade_id,order_id,instrument_id,trader_fingerprint,buy,liquidity_side,notional,builder_fee,fee,total_fee,fee_rate,fee_asset,price,quantity,sequence,occurred_at)
   values($1,'trade','order',6,$2,true,'taker',1,0,0,0,0,'pUSD',1,1,$3,$4)`,
        [id, base[0], seq, base[1]],
      );
    expect(await importReceipts(db)).toBe(2);
    expect(await importReceipts(db)).toBe(0);
    await processEvents(db);
    expect((await reconcile(db)).clean).toBe(true);
  });
});

describe("affiliate recovery, financial safety and access boundaries", () => {
  it("distinguishes unverified registrations and replays the observation idempotently", async () => {
    const id = await ensureBetaUser(db, "did:privy:registered-only");
    await db.query("update beta_users set created_at=$2 where id=$1", [
      id,
      new Date(registered),
    ]);
    expect(
      await recordRegistration(db, id, makeKolCookie(link, touch), now),
    ).toBe(true);
    expect(
      await recordRegistration(db, id, makeKolCookie(link, touch), now),
    ).toBe(false);
    const [r] = await db.query(
      "select 1 from affiliate_referrals where user_id=$1",
      [id],
    );
    expect(r).toBeUndefined();
  });
  it("rejects forged/expired touch evidence and expired campaigns", async () => {
    expect(
      (
        await claimReferral(
          db,
          user,
          trader,
          makeKolCookie(link, touch) + "x",
          now,
        )
      ).status,
    ).toBe("no_touch");
    expect(
      (
        await claimReferral(
          db,
          user,
          trader,
          makeKolCookie(link, now - 31 * 86400000),
          now,
        )
      ).status,
    ).toBe("no_touch");
    await db.query("update kol_campaigns set ends_at=$2 where id=$1", [
      campaign,
      new Date(touch - 1000),
    ]);
    expect(
      (await claimReferral(db, user, trader, makeKolCookie(link, touch), now))
        .status,
    ).toBe("inactive_or_expired");
    await db.query("update kol_campaigns set ends_at=null where id=$1", [
      campaign,
    ]);
  });
  it("rejects a known wallet even under a newly created platform identity", async () => {
    const id = await ensureBetaUser(db, "did:privy:known-wallet-new-user");
    await db.query("update beta_users set created_at=$2 where id=$1", [
      id,
      new Date(registered),
    ]);
    const address = "0x" + "2".repeat(40);
    await db.query(
      "insert into rewards_accounts(address,referral_code,joined_at) values($1,$2,$3)",
      [address, "EXISTING2", new Date(touch - 1000)],
    );
    expect(
      (await claimReferral(db, id, address, makeKolCookie(link, touch), now))
        .status,
    ).toBe("existing_wallet");
  });
  it("accepts additional owned wallets without additional referral credit", async () => {
    const secondary = "0x" + "3".repeat(40);
    const c = await referralWalletChallenge(
      db,
      user,
      secondary,
      "https://perpsx.example",
    );
    await associateReferralWallet(
      db,
      user,
      secondary,
      c.nonce,
      "0x00",
      async () => true,
    );
    await expect(
      associateReferralWallet(
        db,
        user,
        secondary,
        c.nonce,
        "0x00",
        async () => true,
      ),
    ).rejects.toThrow("challenge_expired");
    await ingestEvent(db, {
      ...event("secondary-wallet", "15"),
      fingerprint: fingerprint(secondary),
    });
    expect((await processEvents(db)).processed).toBe(1);
    const [r] = await db.query<{ n: number }>(
      "select count(*)::int as n from affiliate_referrals where user_id=$1",
      [user],
    );
    expect(r.n).toBe(1);
    const [a] = await db.query<{ referral_id: number }>(
      `select referral_id from affiliate_activity a join affiliate_events e on e.id=a.event_id where e.source_id='secondary-wallet'`,
    );
    expect(a.referral_id).toBe(1);
  });
  it("blocks individual referral access across partner scope", async () => {
    await expect(referralDetail(db, partner + 999, 1)).rejects.toThrow(
      "referral_not_found",
    );
    await expect(referralDetail(db, partner, NaN)).rejects.toThrow(
      "invalid_referral",
    );
    await expect(
      operate(db, operator, {
        action: "target",
        partnerId: partner,
        campaignId: 999,
        metric: "volume",
        asset: "pUSD",
        target: "1",
        startsAt: new Date(touch).toISOString(),
        endsAt: new Date(now + 1000).toISOString(),
      }),
    ).rejects.toThrow("campaign_not_owned");
  });
  it("rolls back a failed projection, persists retry state, and recovers after worker restart", async () => {
    await ingestEvent(db, event("faulted", "7"));
    let fail = true;
    const wrap = (inner: Db): Db => ({
      exec: (t) => inner.exec(t),
      query: async <T>(sql: string, p?: unknown[]) => {
        if (fail && sql.includes("insert into affiliate_daily")) {
          fail = false;
          throw new Error("simulated database write failure");
        }
        return inner.query<T>(sql, p);
      },
      tx: (fn) => inner.tx((tx) => fn(wrap(tx))),
    });
    const result = await processEvents(wrap(db));
    expect(result.failed).toBe(1);
    const [state] = await db.query<{
      attempts: number;
      processed_at: string | null;
    }>(
      "select attempts,processed_at from affiliate_events where source_id='faulted'",
    );
    expect(state).toMatchObject({ attempts: 1, processed_at: null });
    const [partial] = await db.query(
      "select 1 from affiliate_activity a join affiliate_events e on e.id=a.event_id where e.source_id='faulted'",
    );
    expect(partial).toBeUndefined();
    await db.query(
      "update affiliate_events set next_attempt_at=now() where source_id='faulted'",
    );
    expect((await processEvents(db)).processed).toBe(1);
    expect((await reconcile(db)).clean).toBe(true);
  });
  it("dead-letters after bounded retries and permits audited administrative replay", async () => {
    await ingestEvent(db, event("dead-letter", "2"));
    const wrap = (inner: Db): Db => ({
      exec: (t) => inner.exec(t),
      query: async <T>(sql: string, p?: unknown[]) => {
        if (sql.includes("insert into affiliate_activity"))
          throw new Error("persistent projection failure");
        return inner.query<T>(sql, p);
      },
      tx: (fn) => inner.tx((tx) => fn(wrap(tx))),
    });
    for (let i = 0; i < 8; i++) {
      await db.query(
        "update affiliate_events set next_attempt_at=now() where source_id='dead-letter'",
      );
      await processEvents(wrap(db));
    }
    const [e] = await db.query<{
      id: number;
      dead_letter: boolean;
      attempts: number;
    }>(
      "select id,dead_letter,attempts from affiliate_events where source_id='dead-letter'",
    );
    expect(e).toMatchObject({ dead_letter: true, attempts: 8 });
    await operate(db, operator, {
      action: "retry_event",
      partnerId: partner,
      eventId: e.id,
    });
    expect((await processEvents(db)).processed).toBe(1);
  });
  it("tracks deposits and withdrawals by immutable finalized source identity", async () => {
    await ingestEvent(db, {
      ...event("deposit", "123.000000000000000001"),
      source: "financial_export",
      kind: "deposit",
      fee: "0",
      builderFee: "0",
    });
    await ingestEvent(db, {
      ...event("withdrawal", "23.000000000000000001"),
      source: "financial_export",
      kind: "withdrawal",
      fee: "0",
      builderFee: "0",
    });
    await processEvents(db);
    const detail = await referralDetail(db, partner, 1);
    expect(detail.summary.find((r) => r.kind === "deposit")).toMatchObject({
      amount: "123.000000000000000001",
      events: "1",
    });
    expect(detail.summary.find((r) => r.kind === "withdrawal")).toMatchObject({
      amount: "23.000000000000000001",
      events: "1",
    });
  });
  it("does not count pre-registration historical fills", async () => {
    await ingestEvent(db, {
      ...event("before-registration", "1000000"),
      occurredAt: new Date(registered - 1).toISOString(),
    });
    await processEvents(db);
    const rows = await db.query(
      "select 1 from affiliate_activity a join affiliate_events e on e.id=a.event_id where e.source_id='before-registration'",
    );
    expect(rows).toHaveLength(0);
  });
  it("preserves immutable source payloads and reward audit history", async () => {
    await expect(
      db.query("update affiliate_events set amount=999 where source_id='one'"),
    ).rejects.toThrow("immutable");
    await expect(db.query("delete from affiliate_rewards")).rejects.toThrow(
      "append-only",
    );
    await expect(db.exec("truncate affiliate_evidence")).rejects.toThrow(
      "append-only",
    );
  });
  it("reconciles settled summary exactly and detects sub-cent discrepancies", async () => {
    const summary = {
      data: [
        { fee_asset: "pUSD", fill_count: 2, notional: "2", builder_fee: "0" },
      ],
    };
    await db.query(
      `update perps_builder_ingestion_state set configured=true,last_error=null,last_rest_sync_at=now(),as_of_sequence=5,latest_receipt_sequence=5,
   settled_summary=$1::jsonb,settled_summary_start=$2,settled_summary_end=$3,settled_summary_synced_at=now(),settled_summary_as_of_sequence=5 where singleton`,
      [JSON.stringify(summary), new Date(touch), new Date(now + 1000)],
    );
    expect((await reconcileSettlement(db)).ready).toBe(true);
    await db.query(
      `update perps_builder_ingestion_state set settled_summary=jsonb_set(settled_summary,'{data,0,builder_fee}','"0.000000000000000001"') where singleton`,
    );
    expect((await reconcileSettlement(db)).ready).toBe(false);
    await db.query(
      "update perps_builder_ingestion_state set settled_summary=$1::jsonb where singleton",
      [JSON.stringify(summary)],
    );
    expect((await reconcileSettlement(db)).ready).toBe(true);
  });
  it("rejects overlapping revenue-share agreements", async () => {
    await expect(
      operate(db, operator, {
        action: "rule",
        partnerId: partner,
        kind: "revenue_share",
        asset: "pUSD",
        rateBps: 100,
        startsAt: new Date(touch).toISOString(),
        endsAt: new Date(now + 86400000).toISOString(),
      }),
    ).rejects.toThrow("overlapping_revenue_share");
  });
  it("approves reconciled rewards and prevents duplicate payments and invalid reversals", async () => {
    await reconcile(db);
    await reconcileSettlement(db);
    const rows = await db.query<{ id: number }>(
      "select id from affiliate_rewards order by id limit 2",
    );
    for (const r of rows) {
      await transitionReward(
        db,
        operator,
        r.id,
        "eligible",
        "source records reviewed",
      );
      await transitionReward(
        db,
        operator,
        r.id,
        "approved",
        "agreement checked",
      );
    }
    await transitionReward(
      db,
      operator,
      rows[0].id,
      "paid",
      "external payout verified",
      "polygon:payment-12345",
    );
    await expect(
      transitionReward(
        db,
        operator,
        rows[0].id,
        "paid",
        "attempt duplicate payout",
        "polygon:payment-67890",
      ),
    ).rejects.toThrow("invalid_reward_transition");
    await expect(
      transitionReward(
        db,
        operator,
        rows[1].id,
        "paid",
        "same payment cannot pay twice",
        "polygon:payment-12345",
      ),
    ).rejects.toThrow();
    await transitionReward(
      db,
      operator,
      rows[0].id,
      "reversed",
      "payment requires correction",
    );
    await expect(
      transitionReward(
        db,
        operator,
        rows[0].id,
        "approved",
        "reactivating reversed reward",
      ),
    ).rejects.toThrow("invalid_reward_transition");
  });
  it("supports milestone commissions idempotently", async () => {
    await operate(db, operator, {
      action: "rule",
      partnerId: partner,
      kind: "referrals",
      asset: "pUSD",
      threshold: "1",
      reward: "10.000000000000000001",
      startsAt: new Date(touch).toISOString(),
      endsAt: new Date(now + 86400000).toISOString(),
    });
    await calculateRewards(db);
    expect(await calculateRewards(db)).toBe(0);
    const [r] = await db.query<{ amount: string }>(
      "select amount::text from affiliate_rewards where source_key='milestone'",
    );
    expect(r.amount).toBe("10.000000000000000001");
  });
  it("supports exact custom intervals and rejects invalid or unbounded report ranges", async () => {
    expect(() => dateRange("bad", "worse")).toThrow("invalid_date_range");
    expect(() => dateRange("2020-01-01", "2026-01-01")).toThrow("366");
    const r = await report(db, partner, {
      from: new Date(now + 1).toISOString(),
      to: new Date(now + 1000).toISOString(),
    });
    expect(r.totals).toHaveLength(0);
    expect(r.daily).toHaveLength(0);
  });
  it("scales projection/replay across a thousand receipts and surfaces review evidence", async () => {
    await db.query(
      `insert into affiliate_events(source,source_id,fingerprint,kind,asset,amount,fee,builder_fee,order_id,market,buy,occurred_at,evidence)
   select 'bulk','bulk-'||n,$1,'fill','pUSD',1,0,0,'bulk-order-'||n,'6',n%2=0,$2,'{"fixture":"load"}'::jsonb from generate_series(1,1000) n`,
      [fingerprint(trader), new Date(now)],
    );
    expect((await processEvents(db, 1200)).processed).toBe(1000);
    expect((await processEvents(db, 1200)).processed).toBe(0);
    await detectAnomalies(db);
    await detectAnomalies(db);
    const reviews = await db.query(
      "select * from affiliate_reviews where category='rapid_opposite_fills'",
    );
    expect(reviews).toHaveLength(1);
    expect(reviews[0].state).toBe("open");
    expect((await reconcile(db)).clean).toBe(true);
  }, 30_000);
});

describe("affiliate evidence corrections", () => {
  it("excludes administratively rejected referrals from totals without rewriting source evidence", async () => {
    const before = await db.query(
      "select event_id from affiliate_activity where referral_id=1",
    );
    await operate(db, operator, {
      action: "referral_review",
      partnerId: partner,
      referralId: 1,
      decision: "excluded",
      reason: "ownership review found invalid acquisition",
    });
    const r = await report(db, partner, {
      from: new Date(touch).toISOString(),
      to: new Date(now + 1000).toISOString(),
    });
    expect(r.totals).toHaveLength(0);
    expect(r.funnel?.lifetime_verified).toBe("0");
    const after = await db.query(
      "select event_id from affiliate_activity where referral_id=1",
    );
    expect(after).toHaveLength(before.length);
    await operate(db, operator, {
      action: "referral_review",
      partnerId: partner,
      referralId: 1,
      decision: "eligible",
      reason: "additional ownership evidence accepted",
    });
  });
});

describe("affiliate cryptographic wallet proof", () => {
  it("accepts a real EOA signature and rejects a different signer", async () => {
    const account = privateKeyToAccount(generatePrivateKey()),
      other = privateKeyToAccount(generatePrivateKey());
    await operate(db, operator, {
      action: "invite_wallet",
      partnerId: partner,
      wallet: account.address,
    });
    const challenge = await walletChallenge(
      db,
      account.address,
      "https://perpsx.example",
    );
    const wrong = await other.signMessage({ message: challenge.message });
    await expect(
      verifyWallet(db, account.address, challenge.nonce, wrong, (message) =>
        verifyMessage({ address: account.address, message, signature: wrong }),
      ),
    ).rejects.toThrow("signature_invalid");
    const signature = await account.signMessage({ message: challenge.message });
    expect(
      await verifyWallet(
        db,
        account.address,
        challenge.nonce,
        signature,
        (message) =>
          verifyMessage({ address: account.address, message, signature }),
      ),
    ).toBe(partner);
  });
});

describe("affiliate unavailable financial coverage", () => {
  it("keeps deposit target achievement unknown without an authoritative coverage window", async () => {
    await operate(db, operator, {
      action: "target",
      partnerId: partner,
      metric: "deposits",
      asset: "pUSD",
      target: "1000",
      startsAt: new Date(touch).toISOString(),
      endsAt: new Date(now + 86400000).toISOString(),
    });
    const r = await report(db, partner, {
      from: new Date(touch).toISOString(),
      to: new Date(now + 1000).toISOString(),
    });
    const target = r.targets.find((t) => t.metric === "deposits");
    expect(target).toMatchObject({
      actual: null,
      achievement_percent: null,
      remaining: null,
      completed: null,
    });
  });
});

describe("affiliate backup and restore", () => {
  it("restores source events, exact amounts, wallet relationships and immutable payout history", async () => {
    const { createBackup, restoreBackup } = await import("../rewards/backup");
    const objects = new Map<string, string>();
    const store = {
      put: async (k: string, v: string) => {
        objects.set(k, v);
      },
      get: async (k: string) => objects.get(k) ?? null,
      list: async (prefix: string) =>
        [...objects.keys()].filter((k) => k.startsWith(prefix)),
    };
    const backup = await createBackup(db, store);
    expect(backup.manifest.affiliateSchemaVersion).toBe(1);
    const fresh = await createTestDb();
    const restored = await restoreBackup(fresh, store, backup.manifestKey);
    expect(restored.rows.affiliate_events).toBe(
      backup.manifest.tables.affiliate_events.rows,
    );
    expect(restored.rows.affiliate_payouts).toBe(1);
    const [r] = await fresh.query<{ amount: string }>(
      "select amount::text from affiliate_payouts order by id limit 1",
    );
    expect(r.amount).toBe("0.018518518351851851");
    expect((await reconcile(fresh)).clean).toBe(true);
    await expect(fresh.query("delete from affiliate_payouts")).rejects.toThrow(
      "append-only",
    );
    await expect(
      restoreBackup(fresh, store, backup.manifestKey),
    ).rejects.toThrow("not empty");
  }, 30_000);
});
