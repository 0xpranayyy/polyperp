# Diligence FAQ & Grant Answer Bank

Honest answers to the questions that actually get asked. Use these as raw material, not
as a script — the value is in having thought it through before someone asks.

**Rule for this document:** where we do not know, it says so. An investor who catches one
invented number discounts everything else you said.

---

## The hard questions

### "Polymarket could just build this themselves. What stops them?"

Nothing stops them, and they may. Two things make it survivable:

Venues historically do not win the terminal layer. Exchanges optimise for listing,
matching and settlement; terminals optimise for one trader's workflow. CME did not build
Bloomberg. Binance did not build TradingView. The incentives diverge — a venue wants
every user, a terminal wants a specific user served completely.

More practically: Polymarket **pays third parties to do this.** The Builder Program with
its fee share, relayer subsidy and public leaderboard is a deliberate decision to make
distribution a partner function. We are doing the thing the programme exists to fund.

### "What happens if Polymarket Perps does not get traction?"

This is the real risk and we should not pretend otherwise. We are a layer on one venue;
if the venue stays small, so do we.

What limits the damage: the integration work is largely venue-shaped, not
venue-specific. Margin maths, precision enforcement, risk-tier handling, order-state
machines and the execution UI transfer to any perps venue. The irreplaceable part is the
account-resolution and attribution plumbing, which is a minority of the codebase.

We would rather state that plainly than claim a diversification story we have not built.

### "You are non-custodial — so what exactly do users trust you with?"

Order construction and risk display. That is a real responsibility, which is why the
audit matters: the two things we control are *what number you see* and *what instruction
gets signed*.

What we are **not** trusted with: collateral, matching, settlement, custody of keys. If
we disappear tonight, every position is intact and manageable directly on Polymarket
tomorrow. That is a materially different failure mode from a centralised venue.

### "What is defensible here? It is a front end."

Three things, in increasing order of durability:

1. **Correct implementation of a hard spec.** Demonstrated, not asserted — see the
   technical case study. Five silent defects found in our *own* code, which is the best
   available evidence of how easy they are to ship.
2. **Readiness for gated features.** TWAP, trailing stops, builder codes and position
   share-cards are deployed on the venue but switched off. There is a dated, knowable
   moment when they open; whoever has already built against them has the only
   implementation that day.
3. **Maker relationships.** If the rewards dashboard brings makers in, the book deepens,
   which makes the terminal better for takers, which attracts more flow. That is a real
   loop and it is the only one here with compounding properties.

We would not claim UI design as a moat. It is not.

### "Why has nobody else done this?"

Mostly timing — the venue is new. Partly difficulty: the audit findings show that doing
it *correctly* is slower than it looks, and a visibly-wrong trading terminal is worse
than none.

If someone else ships a good one, the honest answer is that the market is probably big
enough for more than one and we would rather compete on execution than claim a vacuum
that may not persist.

### "What are the regulatory risks?"

We are not lawyers and have not had counsel sign-off — that is explicitly in the use of
funds. What we have done:

- Non-custodial and non-matching by architecture, not just by policy
- Risk disclosure, terms, privacy, cookie/storage and fees pages shipped
- Clauses genuinely requiring counsel (governing law, arbitration, indemnity, liability
  caps) are marked `TODO(counsel)` rather than invented
- No product analytics; diagnostics are opt-in with wallet addresses and secrets scrubbed

Leveraged derivatives carry real jurisdictional exposure. We would rather fund the review
than guess at it.

### "What is the biggest technical risk you are carrying right now?"

Builder attribution is **not yet wired.** The signing route and credentials exist, but a
previous attempt attached the builder key to the trading client, which threaded auth
headers into the WebSocket session handshake and broke trading entirely. It needs a
separately-scoped client, verified against a funded account.

Until it is wired, routed volume is credited to nobody. It is our top priority and we
state it openly because it will be the first thing a Polymarket engineer checks.

### "How do you make money if you charge zero?"

Today we do not, deliberately. Attribution and leaderboard position come first; the fee
is a configuration change with a 7-day cooldown and 3-day user notice, so it can be
switched on once volume justifies it.

We would rather show real volume at 0bps than model fictional volume at 30bps.

---

## Grant answer bank

Reusable, trimmed to length. Replace brackets.

**Project in one sentence.**
PerpsX is a non-custodial professional trading terminal for Polymarket Perps, letting
traders use their existing Polymarket account with correct risk display, full order
types and keyboard execution.

**Problem being solved.**
Polymarket shipped a perpetual-futures venue; the professional front end for it does not
exist. The sharpest illustration: $75,000/day in maker liquidity rewards is distributed
by a published formula, and no interface shows a maker their score, uptime or projected
share. Separately, implementing a leveraged-trading spec correctly is hard enough that we
found five silent defects in our own integration — each capable of costing a trader money
without throwing a single error.

**Why this team.**
[Fill honestly.] The strongest available evidence is the audit: we read the specification
end to end, checked our implementation against it, found and fixed five correctness
defects, and published the findings with citations. That is the capability the work
requires.

**What the funding enables.**
[Amount] across engineering (maker rewards dashboard, execution tooling, readiness for
gated venue features), liquidity and growth (seeding maker relationships), and external
audit plus legal review of the margin and execution layer.

**Measurable outcomes.**
[One concrete, dated, verifiable milestone. Attributed volume is the best metric because
it is independently verifiable on the public builder leaderboard — which is a genuine
advantage over self-reported numbers.]

**Open-source / ecosystem contribution.**
The integration adapter layer and the correctness findings are publishable and useful to
anyone else building on Perps. [Confirm what you are willing to open-source before
committing to this.]

**Risks and mitigations.**
Single-venue dependency — mitigated by the transferability of the margin, precision and
execution work. Regulatory exposure — mitigated by non-custodial architecture and funded
counsel review. Venue competition — mitigated by readiness for gated features and the
maker-liquidity loop.

---

## Numbers you may quote

All verifiable in Polymarket's public documentation. **Do not round these up.**

| Figure | Value | Source |
| --- | --- | --- |
| Maker liquidity rewards | $75,000/day across markets | `/perps/liquidity-rewards` |
| Base taker fee | 0.0400% | `/perps/learn-about-trading/fees` |
| Base maker fee | 0.0125% | same |
| Top-tier maker rate | −0.0050% (rebate) | same |
| Funding window | 1 hour | `/perps/learn-about-trading/funding` |
| Funding rate cap | 4% per hour | same |
| Builder taker fee ceiling | 100bps | `/programs/builders/fees` |
| Builder maker fee ceiling | 50bps | same |
| Unverified relayer limit | 100 txns/day | `/programs/builders/tiers` |
| Verified relayer limit | 10,000 txns/day | same |

**Numbers we do NOT have** and must not invent: total Perps volume, open interest,
active trader counts, market share, TAM. If a figure like this is needed, cite a dated
third-party source or say it is unavailable.

---

## Pre-send checklist

- [ ] Every `[bracket]` replaced or the line deleted
- [ ] Traction numbers are measured, not estimated — or the card is removed
- [ ] Team slide reflects the actual team; no placeholder advisors
- [ ] Ask amount, allocation and milestone all stated
- [ ] Contact details and links correct and live
- [ ] Builder attribution status stated honestly if asked
- [ ] Deck shared from the Share menu — it is private by default
