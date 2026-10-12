# PerpsX — Diligence questions

**Internal answer guide · verify metrics and dates before each use.** These are concise
answers, not claims of legal, security or investment advice.

## What does PerpsX do?

PerpsX is a web terminal for Polymarket Perps. Users review markets and manage trading
through their own Polymarket account. Polymarket operates the venue and matching engine;
PerpsX is the interface and order-construction layer.

## What is live?

The production app is at [www.perpsxdex.xyz](https://www.perpsxdex.xyz/). The public
instrument catalog returned 88 instruments on 8 October 2026. The founder confirmed
orders were working in the product on 7 October 2026. This does not establish user
traction, uptime, execution quality across every instrument, or revenue.

## How many users and how much volume?

We do not have verified figures in this brief. We will provide a dated source and
definition for each metric before quoting it. Builder attribution is not integrated into
the production order path, so routed notional must not be described as attributed volume.

## How does PerpsX make money?

There is no verified PerpsX revenue in this brief. The product currently charges 0 in
builder fees and does not attach its builder code in the production order path. Polymarket
publishes a fee schedule with maxima of 100 bps for taker orders and 50 bps for maker
orders; these are program limits, not PerpsX's selected rates or realized revenue. Any
builder fee is additive to applicable platform fees and subject to program rules.

## What did Polymarket DevRel offer?

The founder reports that, in a 7 October 2026 meeting, DevRel said it would create a
technical-support group, provide a weekly volume-based bonus, and connect PerpsX to VCs
and incubators. We are waiting for written terms, approval, criteria, amount, timing and
specific introductions. We do not describe this as a signed partnership or booked
revenue. The public Builder Tiers documentation says weekly rewards are subject to
approval.

## Does the $75,000 daily liquidity-rewards pool belong to PerpsX?

No. Polymarket's published Perps program allocates $75,000 per day across active Perps
markets to eligible makers under market-specific scoring rules. It is not company revenue
and is not included in PerpsX's financial model.

## What is technically differentiated?

The team performed an internal specification review and found five issues in its own
integration. The fixes cover market-specific margin inputs, order precision, order-budget
selection, signed-request retry behavior and funding intervals. This demonstrates work
done on this codebase; it does not establish a moat, prevent competition, or replace an
independent audit.

## Is the product audited or legally cleared?

No independent security audit or counsel sign-off is represented here. Perpetual
derivatives involve jurisdiction-specific legal questions. We are seeking qualified
counsel and will describe the product's legal position only after review.

## What is the fundraise?

The amount, currency, security, valuation and runway plan have not been approved in this
brief. The former $500,000 post-money SAFE figure was an unapproved draft and should not
be quoted. See `RAISE.md` and `BUDGET.md` for open founder decisions.

## Source checks

- [Builder Fees](https://docs.polymarket.com/programs/builders/fees)
- [Builder Tiers](https://docs.polymarket.com/programs/builders/tiers)
- [Perps Liquidity Rewards](https://docs.polymarket.com/perps/liquidity-rewards)
- Live instrument snapshot: `https://api.perpetuals.polymarket.com/v1/info/instruments`
