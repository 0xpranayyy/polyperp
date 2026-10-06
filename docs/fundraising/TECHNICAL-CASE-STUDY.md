# Case Study: Auditing a Perps Integration Against Its Specification

*How we found five silent correctness defects in our own Polymarket Perps integration,
what each would have cost a trader, and what it says about building on a new venue.*

**Audience:** technical reviewers, grant committees, exchange partner teams.
**Every claim here is checkable** against Polymarket's public documentation and our
commit history.

---

## Why we ran the audit

Integrating a leveraged-trading venue is not like integrating a payments API. A payments
API fails loudly — a charge either succeeds or it does not. A margin API fails
*silently*: you render a liquidation price, it looks plausible, and nobody discovers it
was wrong until a position closes somewhere unexpected.

So after the integration worked end to end, we did something most teams skip: we read
every page of the Perps specification and checked our implementation against it, line by
line. Not "does it run" — "does it match."

It did not. Here is what we found.

---

## Finding 1 — The liquidation price that was never theirs

**Severity: high. Visible to every user, on most markets.**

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

**Why it would have survived to production:** the error was *conservative-looking* — it
showed liquidation as closer than it actually was. A trader would close early, feel
prudent, and never file a support ticket. Silent wrongness in the safe-seeming direction
is the hardest kind to catch.

**Fix:** derive it — `maintenanceMarginPct: 0.5 / inst.maxLeverage` — and take the
exchange-reported per-position `maintenanceMargin` where the API provides it.

---

## Finding 2 — Refusing orders the exchange would have accepted

**Severity: high. Silently caps usable capital.**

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

**Severity: medium. Breaks large-price markets entirely.**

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

**Severity: critical. Financial.**

A generic retry wrapper sat around network calls, retrying on 503 with exponential
backoff. Standard, careful engineering — and here, actively dangerous.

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

**What makes this finding instructive:** the bug was *introduced by being careful*.
Retry logic is normally a robustness marker. It takes reading the venue's error semantics
to learn that the careful thing is the hazard.

---

## Finding 5 — Funding, off by 8x

**Severity: medium. Mispriced holding decisions.**

Our UI labelled funding `Funding / 8h`, inherited from a local demo engine built before
the real integration. The constant was `FUNDING_INTERVAL_HOURS = 8`.

Polymarket Perps settles funding **hourly**; each instrument reports its own
`funding_interval` (`"1h"`). A trader reading an hourly rate under an "8h" label
misprices carry by a factor of eight.

The same stale assumption had also reached the public landing-page FAQ, which told
visitors funding was "settled every 8 hours."

**Fix:** read `funding_interval` per instrument. Nothing about the funding window is a
global constant.

---

## What we changed structurally

Fixing five defects matters less than making the sixth one impossible. Three changes:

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

**Correctness is tested, not reviewed.** Margin, precision and risk-tier logic sit in a
shared package with unit tests that cite the spec page they encode. Contrast ratios are
asserted against the real stylesheet. Nobody catches a 3.9:1 ratio or an off-by-one
significant figure by reading a diff.

---

## What this says about building on a new venue

Three things we would tell anyone else integrating Perps:

1. **The SDK compiling is not the same as the integration being right.** Ours compiled
   cleanly through all five defects, and still compiled cleanly across an eleven-version
   SDK upgrade — because the code was written defensively enough to absorb type changes
   without noticing semantic ones.

2. **Read the error pages before the happy path.** Three of five findings came from
   `errors.md` and the changelog, not from the tutorial. The tutorial tells you how it
   works; the error reference tells you how it fails, which is where the money is.

3. **Silent defects cluster around numbers nobody questions.** A liquidation price, an
   available balance, a funding interval. They render, they look plausible, and no
   exception is ever thrown. They need to be derived from the venue, every time, with a
   test that fails when someone types a constant.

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

*Last updated [date]. Maintained alongside the implementation; if a claim here and the
code disagree, the code is authoritative and this document is a bug.*
