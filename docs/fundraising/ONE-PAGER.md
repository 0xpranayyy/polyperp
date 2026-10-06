# PerpsX — One Pager

> **Fill before sending:** every `[bracket]` below. Delete this line.

**PerpsX** — a non-custodial professional trading terminal for Polymarket Perps.
[perpsx.app] · [contact@domain] · [Month Year]

---

## What it is

Polymarket launched a full perpetual-futures venue in 2026: a central limit order
book, cross and isolated margin, hourly funding, leverage tiers, liquidation and an
insurance fund, settled in pUSD on Polygon, across crypto, equities, indices and
commodities.

PerpsX is the professional front end for it. Users trade from their **existing
Polymarket account**. We never hold collateral and never match orders — Polymarket's
engine does both. We are the interface layer.

## The gap

A venue and a professional terminal are different products for different users.
Polymarket built the venue; its own interface is tuned for prediction markets and
retail flow. Traders who want depth, risk tooling and keyboard-speed execution have
nowhere purpose-built to go.

The clearest evidence: Polymarket distributes **$75,000 per day** in maker liquidity
rewards via a published scoring formula, and **no interface anywhere shows a maker
their score, uptime or projected share.** The money is already appropriated. Nobody is
helping anyone claim it.

## Who it is for

| Segment | Today's problem |
| --- | --- |
| Active traders | Sizing positions against risk numbers they cannot verify |
| Market makers | $75k/day in rewards with no tooling to track eligibility or score |
| Crossover users | Already hold a Polymarket account; Perps is one deposit away |

The third group has effectively zero acquisition cost — the account already exists.

## Why us

We audited our own integration line-by-line against Polymarket's published Perps
specification and found five defects that were shipping, silent, and wrong in ways
that cost a trader money:

1. **Maintenance margin hardcoded at 5%.** The spec defines it as `0.5 / maxLeverage`,
   per market. The displayed liquidation price was wrong on every market not at 10x.
2. **Order budget read from `withdrawable`.** That figure subtracts the 10%-of-notional
   *withdrawal* floor, which does not gate opening a position — so the UI refused valid
   orders on funded accounts.
3. **No significant-figure clamp.** The venue rejects price or quantity above 5
   significant figures. Any BTC limit above 99,999 was rejected with no explanation.
4. **Signed requests retried on timeout.** Re-invoking produced a new signature, salt
   and timestamp — a second valid request. Deposits and withdrawals could double-apply.
5. **Funding labelled every 8 hours.** It settles hourly. Carry cost understated 8x.

All fixed, committed, and covered by regression tests where the maths allows. The gap
between "wired up an SDK" and "actually correct" is our moat.

## Architecture

```
User's wallet  →  PerpsX terminal  →  Polymarket Perps  →  Polygon
 (holds keys)     (stateless UI)      (book, margin,       (pUSD
                                       liquidation)         settlement)
```

No server-side store of user funds. No custody, no matching — which keeps us out of the
heaviest regulatory categories. If PerpsX goes offline, positions are untouched and
manageable directly on Polymarket.

## Business model

Polymarket's **Builder Program** pays a fee on volume routed with our builder code.
Ceilings are 100bps taker and 50bps maker. **We charge 0 today** — attribution and
leaderboard position first, monetisation second. Revenue = attributed volume × our rate.
Gas on supported operations is subsidised by the builder relayer.

## Status

- **Live on mainnet** against the production venue, every listed market tradeable
- Correctness audit complete; compliance and accessibility surfaces shipped
- **In flight:** builder attribution wiring, Verified-tier application, maker dashboard
- **Traction:** [__ wallets] · [$__ routed volume] · [__ weekly actives] · [rank __]

## The ask

**[$___]**, allocated [__%] engineering · [__%] liquidity & growth · [__%] audit and
compliance.

Beyond capital: **Verified builder status** (lifts the relayer ceiling from 100 to
10,000 transactions/day — the difference between a demo and a product), an introduction
to the Perps team, and early access to the gated feature set.

Milestone this funds: [one measurable outcome, e.g. "$__ monthly attributed volume by
[month]"].

---

*Trading perpetual futures involves risk of loss, including total loss of collateral.*
