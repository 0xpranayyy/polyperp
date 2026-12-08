---
title: Rewards program
description: Points, tiers, quests, streaks, achievements and referrals, and how fills are checked.
category: rewards
order: 1
---

PerpsX Rewards is open to eligible PerpsX users. Joining is optional and takes one free wallet signature. There is no transaction and no gas. Points are awarded only for eligible trades with authenticated Polymarket builder receipts. Every order requires a tagged PerpsX session; opening or increasing exposure also requires approval of the builder fee, shown before approval. If you decline or revoke approval, opening or increasing orders pause. Reduce-only orders do not need fee approval, but still require the tagged session. Cancellations remain available.

> [!IMPORTANT]
> Points have **no cash value**. They are not a token, security or claim on PerpsX, cannot be transferred or sold, and may be adjusted or reset. See the [Rewards terms](/legal/rewards).

## Earning points

Only attributed receipts matched to the signed-in Rewards wallet count toward fill-based points, quests, streaks, achievements or trading-based referral credits. Existing history has not been recalculated.

{{rewards-earning}}

## Tiers

Lifetime points set your tier, and higher tiers multiply the points you earn from future volume.

{{rewards-tiers}}

## Seasons, quests and streaks

- **Seasons** run weekly from Monday 00:00 UTC and have their own leaderboard.
- **Daily quests**: three fresh goals every UTC day, the same for everyone.
- **Streaks**: trade on consecutive UTC days. From day 3 you earn a daily streak bonus.

## Achievements

One-off badges for milestones such as your first maker fill, five different markets or $100k in lifetime volume. Locked achievements show your progress, and the closest one is marked **Next up**.

## Referrals

You can share a referral link from the Rewards page. Trading-based referral credits apply only to eligible attributed receipts.

## How fills are checked

PerpsX reads authenticated builder earnings receipts from its restricted read-only receipt database. Receipts include a stable earning ID, trade ID and trader wallet fingerprint; rewards are deduplicated by earning ID and matched against the signed-in Rewards wallet. The public trade tape alone does not prove ownership.

> [!NOTE]
> Existing point totals and past claims have not been retroactively verified or recalculated. Do not rely on them as proof of wallet-owned trading activity or for payouts.

## Leaving

**Settings → Privacy → Leave Rewards** deletes your points and receipt-matched fills from the Rewards server.
