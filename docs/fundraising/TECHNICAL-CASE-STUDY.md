# PerpsX — Internal review of its Polymarket Perps integration

**Internal engineering review · 8 October 2026 · not an independent security audit**

This note records five issues found in PerpsX's own integration code and the corrective
work. These are code-review findings, not confirmed user losses. The fixes reduce known
risks; they do not establish that every integration path is correct or secure.

**Audience:** technical reviewers, grant committees, exchange partner teams.
Claims below should be checked against the linked Polymarket documentation and current
code. If behavior changes, the code and live venue documentation take precedence.

---

## Review scope

The team reviewed the Perps integration against published market, margin, precision,
error-handling and funding rules. The issues below were in PerpsX's own code. This record
does not assert that any user experienced a loss because of them.

---

## Finding 1 — The liquidation price that was never theirs

**Potential impact: inaccurate liquidation-price display on instruments with other maximum leverage.**

Our adapter contained:

```ts
maintenanceMarginPct: 0.05,   // hardcoded
```

The specification is explicit:

> `MM = Notional × MMR` where `MMR = 0.5 / MaxLeverage`
> — [Margin](https://docs.polymarket.com/perps/learn-about-trading/margin)

Maintenance margin is a **per-market** rate derived from that market's maximum leverage.
On a 20x market it is 2.5%. On a 40x market, 1.25%. Only on a 10x market does it happen
to equal the 5% we had hardcoded.

That constant fed directly into the liquidation price shown in the trade panel. So on
every market that is not 10x, we displayed a liquidation price that was not the user's.

**Fix:** derive it — `maintenanceMarginPct: 0.5 / inst.maxLeverage` — and take the
exchange-reported per-position `maintenanceMargin` where the API provides it.

---

## Finding 2 — Refusing orders the exchange would have accepted

**Potential impact: an incorrect client-side rejection of an otherwise admissible order.**

We sized orders against `portfolio.withdrawable`. That is the wrong number, and the
specification says so directly:

> Withdrawals must leave enough collateral to cover existing margin commitments and at
> least **10% of the total notional value of all open positions**. […] The 10% floor
> applies to withdrawals, independently of the leverage used to open a position. It does
> not increase the opening-margin requirement.

`withdrawable` has the 10%-of-notional withdrawal floor already subtracted. That floor
deliberately does **not** gate opening a position. By budgeting orders against it, we
refused valid orders with "Insufficient margin" on properly funded accounts — and the
error got worse the more leverage a user ran, because the floor bites hardest above 10x.

**Fix:** budget against the exchange's own `available_order_margin` where present,
otherwise `equity − reservedInitialMargin`, which is the pre-trade check the matching
engine actually applies. `withdrawable` still gates withdrawals, where it belongs.

---

## Finding 3 — The five-significant-figure rule

**Potential impact: exchange rejection of values that exceed the precision constraints.**

The venue applies **two independent** precision limits to price and quantity: instrument
decimal places, *and* a cap of five significant figures. Violating either is a rejection
(`price exceeds allowed significant figures`).

We enforced only the first, with `value.toFixed(decimals)`.

A BTC limit at `97500.12` satisfies `price_decimals: 2` perfectly — and carries seven
significant figures. Rejected, with no client-side explanation.

**Fix:** a `quantize()` function enforcing both constraints, with **directional**
rounding — buy limits round down, sell limits round up, quantity always down, so
rounding can never make an order more aggressive than the user asked for.

One subtlety worth noting: a *protective* IOC limit must round the opposite way. Round a
buy's protective limit down below the best ask and it rests instead of crossing, turning
a market order into an instant no-fill. Same function, inverted direction, and the
reasoning is documented at the call site.

This is covered by a property-style test that sweeps magnitudes and decimal settings and
asserts the output always satisfies both limits.

---

## Finding 4 — The retry that could move money twice

**Potential impact: duplicate signed requests when a timeout follows admission.**

A generic retry wrapper had been applied to signed operations as well as safe reads.

> A `503` does not prove that the request did not execute. A load-shed rejection happens
> before dispatch, but an engine response timeout can occur **after the request was
> admitted**. […] Signed balance changes: resend only the exact original signed request.
> Do not generate a new signature, salt, or timestamp.
> — [Errors](https://docs.polymarket.com/perps/errors)

Retrying by re-invoking the SDK method produces a **freshly signed request** — a second,
distinct, entirely valid instruction. For `PATCH /v1/trade/margin` the spec is blunter
still: `amt` is a signed *delta*, not a replacement balance, so a re-signed retry applies
the delta twice.

Our deposit and withdrawal paths were both wrapped in that retry.

**Fix:** separate the two classes. Reads and idempotent updates keep backoff (now also
honouring `Retry-After`). Signed, funds-moving operations run **exactly once** and
surface an `IndeterminateResultError` — because after a timeout the honest answer is "we
do not know", and the correct recovery is reconciliation, not retry. The error copy says
so, instead of inviting the user to try again.

Retrying is safe only when the operation and the venue's semantics support it. Reads keep
their bounded backoff; signed balance changes are submitted once and surfaced for
reconciliation if their result is uncertain.

---

## Finding 5 — Funding, off by 8x

**Potential impact: a stale or incorrect funding interval shown to the trader.**

Our UI labelled funding `Funding / 8h`, inherited from a local demo engine built before
the real integration. The constant was `FUNDING_INTERVAL_HOURS = 8`.

Polymarket Perps settles funding **hourly**; each instrument reports its own
`funding_interval` (`"1h"`). A trader reading an hourly rate under an "8h" label
misprices carry by a factor of eight.

The same stale assumption had also reached the public landing-page FAQ, which told
visitors funding was "settled every 8 hours."

**Fix:** read `funding_interval` per instrument. Nothing about the funding window is a
global constant.

## Scope and remaining limitation

These findings describe review of PerpsX's implementation. No third-party security firm
reviewed this code, and this document is not an audit certificate. One known display
limitation remains: the app estimates tick size from price decimals because the pinned SDK
instrument schema does not expose an explicit tick-size field. The displayed increment
may be inaccurate for a market with a coarser tick.

---

## What we changed structurally

The review led to changes in the production Perps integration:

**The adapter reads the instrument.** The root cause of three findings was an adapter
that mapped three fields off each instrument and invented the rest. It now maps what the
venue publishes — `funding_interval`, `min_notional`, `max_market_notional`,
`max_limit_notional`, `risk_tiers`, `isolated_only`, `max_order_count`, `price_bounds`,
`liquidation_fee`. Invented constants were the bug class; reading the source is the fix.

**Unknown statuses fail closed.** Order-status mapping used to fold anything unrecognised
into `open`. A status we do not recognise is far more likely to be a new *terminal* state
than a new resting one, and showing a dead order as live on the book is the worse
failure. It now resolves to `cancelled`, and we added the `instrument_close_only` and
`instrument_settled` states from the 2026-09-27 release before any instrument has used
them.

Margin, precision and risk-tier calculations have focused shared-package tests. These
tests cover the encoded rules; they are not a substitute for a full integration or
independent security review.

---

## Engineering implications

Three lessons from this integration:

1. **SDK compilation does not prove semantic correctness.** The five issues were found
   through comparison with venue rules, not TypeScript errors.

2. **Review error behavior as well as the happy path.** Retry and acknowledgement rules
   affect whether an uncertain signed request can safely be repeated.

3. **Risk values should follow venue metadata.** Margin, order availability and funding
   interval should use current instrument/account fields and have focused tests.

---

## Verification

| Claim | Where to check |
| --- | --- |
| Margin formula | `docs.polymarket.com/perps/learn-about-trading/margin` |
| Withdrawal floor | same page, "Withdrawal Margin Requirements" |
| Significant figures | `docs.polymarket.com/perps/errors` |
| 503 / re-signing | same page, "Transient Overload" |
| Hourly funding | `docs.polymarket.com/perps/learn-about-trading/funding` |
| New terminal statuses | `docs.polymarket.com/changelog/perps`, 2026-09-27 |
| Our fixes | commits `1ceb438`, `ab1c605` |

*Last updated 8 October 2026. Verify every code claim against the current production branch
before sharing; this note is an engineering summary, not an assurance report.*
