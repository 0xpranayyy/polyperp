# PerpsX — Raise

**$500,000 pre-seed · post-money SAFE · [valuation cap TBD]**

Contact: perpsxdex@gmail.com · perpsxdex.xyz

---

## Where this came from

Polymarket's developer-relations team met us on 7 October 2026 and committed to
three things:

1. **A direct channel to their engineering and technical support team.**
2. **A weekly volume bonus** on the flow we route. Amount not yet quantified.
3. **Introductions to VCs and incubators** in their network.

This raise exists because of the third one. We are not cold-pitching: the
exchange we build on is making the introductions. That is the strongest
validation available to a third-party builder, and it is why the ask is sized
to close quickly from angels and ecosystem funds rather than requiring a lead.

---

## What we are

A non-custodial trading terminal for Polymarket's perpetual futures. Users
trade their own Polymarket account through our interface; Polymarket's engine
matches the orders and holds the collateral. We never custody funds and never
match trades.

Live on Polygon mainnet across all 88 listed markets — 40 crypto, 38 single
stocks, 6 indices, 4 commodities.

---

## How the money comes in

Three lines, in the order they arrive:

| Line | Status | Mechanism |
| --- | --- | --- |
| **Weekly volume bonus** | Committed by Polymarket, amount TBD | Paid on flow we route |
| **Builder fee** | Available, set to 0 today | Up to 100bps taker / 50bps maker on attributed volume |
| **Maker rewards** | Available to our users, not us | $75,000/day distributed by Polymarket; we win the users who claim it |

Revenue is **attributed volume × our rate**. We charge zero today on purpose:
attribution and leaderboard position first, monetisation second. The rate is a
configuration change with a 7-day cooldown and 3 days of user notice, so it is
easy to switch on and hard to abuse.

**The volume bonus matters more than the fee right now.** It pays from the first
routed trade, needs no price increase to our users, and it is money Polymarket
has already decided to spend on builders.

---

## Why us, concretely

We read Polymarket's perpetuals specification end to end and checked our
implementation against it line by line. We found five defects in our own code.
Each was shipping, none threw an error:

1. **Maintenance margin hardcoded at 5%.** The spec defines it per market as
   `0.5 / maxLeverage`. Our liquidation price was wrong on every market not at
   10x — and wrong in the conservative-looking direction, so no user would ever
   have reported it.
2. **Order budget read from `withdrawable`.** That figure subtracts a
   10%-of-notional withdrawal floor which does not gate opening a position. We
   refused valid orders on funded accounts, worse the more leverage they ran.
3. **No 5-significant-figure clamp.** `97500.12` satisfies `price_decimals: 2`
   and has seven significant figures. Every Bitcoin limit above 99,999 was
   rejected with no explanation.
4. **Signed requests retried on timeout.** Re-invoking the SDK mints a new
   signature, salt and timestamp — a second valid request. Deposits and
   withdrawals could double-apply. Polymarket's own error documentation warns
   about exactly this.
5. **Funding labelled every 8 hours.** It settles hourly. Cost of carry
   understated by a factor of eight, including on our public FAQ.

All fixed, with regression tests where the maths allows.

The argument is not that Polymarket's spec is unclear — it is correct and
public. The argument is that implementing a leveraged-trading spec correctly is
harder than it looks, the failures are silent, and we have already paid that
cost. That is the moat, and it is demonstrable rather than asserted.

---

## Use of funds

| Allocation | Amount | What it buys |
| --- | --- | --- |
| **Team & engineering** — 56% | $280,000 | Two founders on modest salary plus one senior engineer, 18 months |
| **Security audit & legal** — 17% | $85,000 | External audit of the margin and execution layer; counsel on governing law, arbitration, indemnity and liability terms |
| **Liquidity & maker incentives** — 17% | $85,000 | Seeding market makers so the book our users trade on is worth trading on |
| **Infrastructure & operating** — 10% | $50,000 | Hosting, data, monitoring, tooling |

**18 months of runway.** Long enough to get attributed volume producing and the
maker dashboard shipped, which is what a seed round will be priced on.

### Why an audit is a line item, not an afterthought

Our correctness review is our own. For a product that displays liquidation
prices and signs orders, a third-party audit of that specific layer is the
difference between "we checked" and "it was checked". We would rather fund it
than claim it.

---

## Milestones

Measurable, dated, and in most cases independently verifiable.

| When | Milestone | How it is verified |
| --- | --- | --- |
| Month 1 | Builder attribution live | Our volume appears on Polymarket's **public** builder leaderboard — not self-reported |
| Month 2 | Weekly volume bonus flowing | Payments received |
| Month 4 | Maker rewards dashboard shipped | A maker can see their score, uptime and projected share |
| Month 6 | [$___] monthly attributed volume | Public leaderboard |
| Month 9 | External audit complete | Published report |
| Month 12 | Gated venue features live on release day | TWAP, trailing stops, in-place order edits |

The month-6 volume number is the one figure we have deliberately left blank. We
do not have usage data yet, and inventing a projection for a product with no
users would be the least credible thing in this document. We will set it with
whoever leads, against the first month of real attributed volume.

---

## What is not finished

Stated plainly, because diligence will find it.

- **Builder attribution is not yet wired.** The signing route and credentials
  exist; the wiring does not. A previous attempt attached the builder key to
  the trading client, which threaded auth headers into the Perps WebSocket
  handshake — browsers cannot set custom headers on a WebSocket upgrade — and
  broke trading outright. It needs a separately scoped client. This is now the
  first question for our new engineering channel, and it is milestone one.
- **No meaningful usage.** We have been heads-down on correctness. We wanted
  the numbers right before driving traffic at it.
- **The audit is ours, not a third party's.** Funded by this raise.
- **Single-venue dependency.** If Polymarket Perps stays small, so do we. What
  limits the damage: the margin, precision, risk-tier and execution work is
  venue-shaped rather than venue-specific and transfers to any perps venue. The
  account-resolution and attribution plumbing is the only genuinely
  Polymarket-specific part, and it is a minority of the codebase.

---

## Terms

- **Instrument:** post-money SAFE
- **Amount:** $500,000
- **Valuation cap:** [TBD — set with the first committed investor]
- **Discount:** none
- **Pro-rata:** [TBD]
- **No token component.** Our revenue is builder fees and volume bonuses paid in
  pUSD. That is cash flow, not a token story, and we would rather not invite
  questions about a token we have no plan to launch. If an investor wants a
  token side-letter we will discuss it, but we are not offering one by default.

---

## Team

**Pranayy** — co-founder, engineering. Built PerpsX end to end: the Polymarket
integration, order routing, margin, execution. Ran the specification audit that
produced the five findings above.

**Sol Investigator** — co-founder, growth. Distribution, community, and the
market-maker relationships that determine whether the order book is worth
trading on. [One line of track record to add.]

Two people, shipped against a live exchange, and found five correctness bugs
doing it.

---

*Trading perpetual futures carries risk of loss, including the whole of the
collateral committed.*
