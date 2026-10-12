# PerpsX | Investor introduction

**October 2026**

## Slide 1 — PerpsX

**A trading terminal for Polymarket Perps**

Live product · www.perpsxdex.xyz · October 2026

## Slide 2 — One workspace for the Perps trading workflow

- **Discover** Polymarket Perps instruments.
- **Evaluate** prices, charts and order-book depth.
- **Trade** through the user's Polymarket account.
- **Manage** open orders, fills and positions in the same terminal.

## Slide 3 — PerpsX is the interface; Polymarket is the venue

**Trader's Polymarket account → PerpsX terminal → Polymarket venue and settlement**

We provide the interface and order workflow. Polymarket operates the venue, matching,
margin and settlement. PerpsX does not operate an exchange or custody trading collateral.

## Slide 4 — A focused workspace for Perps traders

We are building for active Perps traders who want to review markets, place orders and
manage positions in one terminal.

We have not yet measured how many traders need this workflow, how often they would return,
or what they would pay for it. Those are the questions our next product work must answer.

## Slide 5 — The product is live; usage is still to be measured

- The production application is live.
- Order placement was working in production on 7 October 2026.
- We do not yet have verified user, retention, attributed-volume or revenue figures for
  this introduction.
- Builder attribution is not connected to the production order path.

## Slide 6 — Work on order and market-data correctness

- Market-specific margin inputs
- Order-price and quantity precision
- Available order-budget calculations
- Safe handling of uncertain signed operations
- Instrument-specific funding intervals

These changes followed an internal integration review. The review was not an independent
security audit.

## Slide 7 — How we plan to reach early users

Our initial audience is active Polymarket Perps traders looking for a dedicated trading
workspace.

- Make the product easy to find and try.
- Speak directly with traders and learn where the workflow helps or falls short.
- Test relevant ecosystem introductions.

We have not measured channel conversion or acquisition cost.

## Slide 8 — Revenue depends on verified order attribution

Builder attribution is not connected to the production order path, and no builder-fee
revenue is claimed.

Before building a revenue model, we need to confirm the supported Perps attribution path,
verify it with test orders, and confirm the applicable program terms and user fees with
Polymarket. The volume-based bonus discussed in a meeting is excluded until written terms
and payment records are available.

## Slide 9 — Near-term milestones

1. **Attribution:** confirm the Perps path and verify test-order attribution.
2. **Product use:** measure activation, repeat use, order outcomes and support needs.
3. **Risk review:** scope external security and legal work with qualified providers.
4. **Operating plan:** cost the milestones and set the financing target from that plan.

We have not set a round size or terms.

## Slide 10 — What we'd like to discuss

- Feedback on the product and the trader workflow.
- The evidence investors would expect at this stage.
- Introductions to investors or incubators familiar with early-stage trading products.

www.perpsxdex.xyz · Contact through the Polymarket team

## Source and wording notes

- Product state and order-path description checked 8 October 2026. No customer or trading
  outcomes are inferred from the interface.
- Public Builder Program information: <https://docs.polymarket.com/programs/builders/fees>
  and <https://docs.polymarket.com/programs/builders/tiers>. Applicability to this Perps
  order path is unconfirmed.
- The volume-based bonus and possible introductions were discussed verbally at the
  founder's 7 October meeting; written terms have not been provided.
- Engineering changes are described in `TECHNICAL-CASE-STUDY.md`. This was an internal
  review, not an independent audit.
