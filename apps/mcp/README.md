# @polyperp/mcp

A stdio [MCP](https://modelcontextprotocol.io) server that lets an agent — Claude Code, Codex, anything that speaks MCP — read PerpsX market data, read the account, and **place and cancel real orders on Polymarket Perps**.

This trades real money on a live account. The limits below are enforced by this process before anything is signed; they are not instructions to the model.

---

## Contents

- [What it can and cannot do](#what-it-can-and-cannot-do)
- [Setup](#setup)
- [The credential model](#the-credential-model)
- [Risk limits](#risk-limits)
- [Builder attribution](#builder-attribution)
- [The kill switch](#the-kill-switch)
- [Order safety](#order-safety)
- [Tools](#tools)
- [Files on disk](#files-on-disk)
- [Development](#development)
- [Design notes](#design-notes)

---

## What it can and cannot do

**Can**: read every listed market, its book, candles and funding history; read the authorised account's balance, positions, open orders, fills and funding payments; place, cancel and close positions; set leverage and margin mode; halt itself.

**Cannot**, by construction:

- **Move money.** Deposits, withdrawals and transfers are not implemented, and the server holds no wallet key, so it cannot sign a transaction even if they were. Moving money is a separate decision from trading, and it is not in this version.
- **Open its own trading session.** It only ever *resumes* the session key it was given. When that key expires, every account and trading tool returns `session_expired` and says to re-authorise. It never starts a signing flow — nobody is at the keyboard to approve one, and a silently minted key would be a multi-day trading grant nobody agreed to.
- **Place an order in one call.** `place_order` and `close_position` always preview first. See [Order safety](#order-safety).
- **Trade unattributed.** Every order is gated on PerpsX builder attribution, and new exposure additionally requires this account's fee
  approval, the same rule `apps/web` enforces. See [Builder attribution](#builder-attribution).

---

## Setup

### 1. Install and build

```bash
npm install
npm run build -w @polyperp/shared
npm run build -w @polyperp/mcp
```

`@polyperp/shared` must be built first — this package imports its compiled types and risk maths.

> **About the lockfile.** `@modelcontextprotocol/sdk` is a new dependency. It has been added to
> `package-lock.json` with `npm install --package-lock-only`, so a `npm ci` from a clean checkout installs it.
> `--package-lock-only` was used deliberately: in this repo `node_modules` is a symlink shared with the main
> checkout and a running dev server, and a full install would also reconcile that tree (it is currently out of
> sync with the lockfile — tiptap missing, `@privy-io/react-auth` at 2.25.0 against a locked 3.52.1). Resolving
> this package added entries only; no existing package was re-resolved.
>
> The repository's locked `zod` is `3.22.4`; the MCP SDK needs `zod` 4, which is why this package pins
> `zod: ^4.6.7` as its own dependency. The lockfile nests 4.6.7 under `apps/mcp/node_modules` and leaves the rest
> of the repo on 3.x, as intended.

### 2. Give it a key, once, on this machine

There are two ways in. Both end with a delegated 7-day Perps key at
`~/.perpsx-mcp/credentials.json`, mode `0600`, and neither ever stores the account wallet's own key.

#### a. From the web app — the normal way

In the PerpsX web app, open **/agent**, approve the fee if you have not already, and press
**Generate agent key**. One wallet signature. The page shows a token once; copy it and run:

```bash
 npm run login -w @polyperp/mcp -- pxa1_…
```

Note the leading space, which keeps the token out of your shell history. Better still, leave the token off
and paste it when prompted:

```bash
npm run login -w @polyperp/mcp
```

The token is a bearer credential: anyone holding it can trade the account until the key is revoked. It goes
from the page to your terminal and is never sent to a PerpsX server — see the reasoning in
`apps/web/src/lib/polymarket/agent-token.ts`. `login` validates it, proves it against Polymarket with one
authenticated read, and only then writes it; a token that cannot read the account is never saved, so a failed
login leaves a working credential untouched.

Revoke it any time at **/agent**, or by signing out other sessions in **Settings**.

Note that the token also carries the account's CLOB API credentials, which **do not expire**:
`openPerpsSession` needs a `BaseSecureClient`, and without them the SDK asks the signer for a typed-data
signature that an unattended server cannot give. Revoking the Perps key stops Perps trading but leaves those
credentials valid.

#### b. From the account wallet's private key — for an operator

```bash
 PERPSX_MCP_SIGNER_KEY=0x… npm run authorize -w @polyperp/mcp
```

Note the leading space, which keeps the key out of your shell history; a secret helper is better still. The key is the private key of the wallet that controls the Polymarket account. It is used once, to authorise a delegated trading session, and is **never stored, logged or echoed** — it is gone when the command exits.

The command prints the resolved Polymarket account, opens a 7-day delegated session key labelled `PerpsX MCP (agent trading)`, proves it works with one authenticated read, and writes it to `~/.perpsx-mcp/credentials.json` at mode `0600`. If no risk config exists yet it also writes a conservative starting one — **review it before letting an agent trade.**

Optional environment variables:

| Variable | Default | Meaning |
| --- | --- | --- |
| `PERPSX_MCP_SIGNER_KEY` | — | Required. The account wallet's private key, used once. |
| `PERPSX_MCP_WALLET` | resolved Deposit Wallet | Pin a specific Polymarket account wallet you control. |
| `PERPSX_MCP_SESSION_DAYS` | `7` | Session lifetime, up to the venue's 7-day maximum. Shorter is safer. |
| `PERPSX_MCP_HOME` | `~/.perpsx-mcp` | Where credentials, config, the halt flag, order state and the audit log live. |

If the signer has no deployed Polymarket wallet yet, the command says so and stops: finish wallet setup in the PerpsX web app first. If Polymarket's limit of labelled sessions for the account is full, revoke an old one in the web app's trading-session list and re-run.

### 3. Set your risk limits

Edit `~/.perpsx-mcp/config.json`. See [Risk limits](#risk-limits). **There is no permissive default**: with no config file, every write tool refuses. A missing config does not mean "unlimited".

### 4. Add it to your agent

```bash
claude mcp add perpsx -- node /absolute/path/to/polyperp/apps/mcp/dist/index.mjs
```

For Codex or any other client, the equivalent stdio entry is `command: node`, `args: ["/absolute/path/to/apps/mcp/dist/index.mjs"]`. Set `PERPSX_MCP_HOME` in the server's environment if you are not using the default.

### 5. Check it

```bash
npm run smoke -w @polyperp/mcp
```

Starts the real server over stdio, exercises every read tool against the live venue, then drives every write tool against an isolated home with an expired session and tight limits to confirm each refusal. **It places no orders.**

---

## The credential model

### What is stored

`~/.perpsx-mcp/credentials.json`, mode `0600`:

| Field | What it is |
| --- | --- |
| `account` | The signer address, the Polymarket account wallet, and the wallet type (`0` EOA, `1` proxy, `2` safe, `3` deposit wallet). Public identity data. |
| `perps` | The delegated Perps session key: `proxy`, `privateKey`, `secret`, `expiresAt`. **Secret.** |
| `clob` | The SDK's separate CLOB API credentials. **Secret.** |

A Polymarket Perps trading session is a *delegated* key, authorised for at most 7 days by one EIP-712 signature from the account wallet. Orders are signed by that delegated key, not by the wallet. A process holding only the delegated key can therefore trade and nothing else: it cannot move funds off the account, and it stops working on its own at `expiresAt`.

The CLOB credentials are stored alongside it because with them present `createSecureClient` authenticates without asking the signer for a typed-data signature (see `beginAuthentication` in `@polymarket/client`). That is what lets this server start unattended with **no wallet key anywhere**. At run time the server passes a *sealed signer*: it can state the account address and throws on any attempt to sign, so if the SDK ever did need a wallet signature the call fails loudly rather than the server quietly holding a key that could move funds.

### Why a new session key rather than reusing the web app's

The web app stores its session credentials in IndexedDB, encrypted with a **non-extractable** AES-GCM key (`apps/web/src/lib/polymarket/credentials.ts`). By design they cannot leave the browser — there is nothing to reuse, and weakening that to export them would be strictly worse for the product.

A separate key is also the better choice on its own merits:

- It carries its own label, so it is visible and revocable on its own in the web app's trading-session list, without disturbing the browser session.
- Its expiry is a hard ceiling on how long an agent can trade without a human in the loop.
- Revoking agent access never means re-approving a signature in the browser, and vice versa.

The cost is one of Polymarket's limited labelled-session slots per account, and one more place a secret lives.

### Rules this server holds to

- Credentials live **outside the repository**, under `PERPSX_MCP_HOME`, in a `0600` file written atomically (temp file + rename).
- A credential file that other users on the machine can read is **refused**, with the `chmod` to fix it. A credential this loose should be replaced, not used.
- Secret values are registered with a scrubber at load. Every log line, audit entry and error message passes through it, so a secret quoted back by an SDK error cannot reach a log or a tool result.
- No tool returns key material. `session_status` returns the account addresses and the expiry; it does not return the session proxy, the private key or either secret.
- No tool description or response contains a credential, so nothing secret enters a model's context.
- Expiry is explicit and terminal: `session_expired`, naming the expiry instant and the command to re-authorise. A session is treated as gone 60s before its stated expiry, so a call cannot race the clock.

### Revoking agent access

Revoke the `PerpsX MCP (agent trading)` session in the PerpsX web app's trading-session list, and delete `~/.perpsx-mcp/credentials.json`. The session key stops working at the venue immediately; deleting the file stops this server using it. Either alone is enough to stop trading.

---

## Risk limits

`~/.perpsx-mcp/config.json`, re-read from disk on **every** call that needs it — editing it takes effect on the next tool call, with no restart. A file that becomes unreadable fails closed.

```json
{
  "maxNotionalPerOrder": 100,
  "maxLeverage": 3,
  "maxOpenNotional": 250,
  "dailyLossLimit": 50,
  "allowedMarkets": null,
  "previewTtlMs": 45000
}
```

| Key | Required | Meaning |
| --- | --- | --- |
| `maxNotionalPerOrder` | yes | Largest notional (quantized size × reference price, USD) a single order may carry. |
| `maxLeverage` | yes | Hard leverage ceiling, on top of the instrument's own maximum and its leverage tiers. |
| `maxOpenNotional` | yes | Cap on total mark-valued open position notional across all markets, *after* this order. |
| `dailyLossLimit` | yes | Net realised loss for the current UTC day, USD, at which risk-increasing orders stop. |
| `allowedMarkets` | no | Symbols or ids the agent may trade. `null` or absent means any listed market. `[]` blocks every market. |
| `previewTtlMs` | no | How long a preview stays confirmable, 3 000–60 000. Default 45 000. An expired one re-prices rather than failing. |
| `builderStatusUrl` | no | Where the builder-attribution policy is read from. Defaults to production. See [Builder attribution](#builder-attribution). |

Unknown keys are rejected, so a typo cannot silently disable a limit. Zero and negative values are rejected.

**`dailyLossLimit` is measured** as realised PnL on the day's closing fills, minus fees actually charged, plus funding (negative when the account paid), for the current UTC day. Unrealised PnL is deliberately excluded: the limit is about losses the account has taken, not marks that may come back.

A refusal names the limit and the actual number, and carries both in `details`:

```
Order notional $420.00 on BTC-USD exceeds this server's maxNotionalPerOrder of $100.00. Nothing was sent.
```

```
This order would take total open notional to $310.00 ($260.00 already open + $50.00 new),
over this server's maxOpenNotional of $250.00. Nothing was sent. Reduce size, or close something first.
```

### Exits are never trapped

Reduce-only orders and `close_position` are exempt from the **halt flag**, the **daily loss limit** and the **open-notional cap** — a limit must never leave an account unable to get out of a position. `maxNotionalPerOrder`, `maxLeverage` and `allowedMarkets` still apply to them, and every order still needs the
[builder attribution](#builder-attribution) gate. Reduce-only orders do not need fee approval, but they do need the tagged session. `cancel_order` and `cancel_all` only reduce risk and are never blocked.

### Order of checks

Cheapest and most categorical first, so a halted or out-of-scope request costs no venue reads at all: halt → allowed market → leverage → builder attribution → *(book, portfolio and fills are read here)* → the venue's own pre-trade rules → per-order notional → daily loss → open notional. Every one of them is then re-checked immediately before signing, so a halt set, or a limit tightened, while the reads were in flight still stops the order.

---

## Builder attribution

`apps/web` will not submit any order unless it is attributed to the PerpsX builder — see
`assertOrderSubmissionAllowed` in `apps/web/src/lib/api.ts`. Opening or increasing exposure also requires
the trader's fee approval. In
production that policy is **mandatory**, so a server without the same gate would place untagged orders
against a rule every human trader on PerpsX is held to. This server applies it.

### How it works

The policy is read from the PerpsX server's own `/api/builder/status`, not from this machine's
environment. That endpoint has already applied the environment parse, the operator pause flag and
Polymarket's builder-registration check (`apps/web/src/lib/server/builder-fee.ts`), so reading it keeps
one source of truth and honours the operator kill switch. Its address and rate are public — a trader is
shown both before approving — so nothing secret is fetched, cached or logged here.

The session itself carries the tag. Stored credentials hold no attribution, so a **resumed** session is
opened with `builderAttribution` exactly as a new one is. If the venue refuses the builder selector, the
server falls back to an untagged session only when attribution is optional; under a mandatory policy it
surfaces the failure instead of quietly untagging.

`session_status` reports the whole picture under `builderAttribution`: the gate verdict, whether the open
session is tagged, whether this account has approved, the effective rate it would pay on a new fill, and
the server's reason if the policy is off. `canTrade` is false whenever the gate would refuse.

### Fail-closed

A policy that cannot be read **blocks every order**, as it does in the browser. An unreadable rule is
treated as mandatory rather than skipped, so a status outage cannot silently untag an order. Reduce-only
orders do not need fee approval, but still need verified attribution. Cancelling resting orders remains available.

| Refusal | Means |
| --- | --- |
| `attribution_unavailable` | The policy could not be read, or the session is not tagged for the current builder. |
| `builder_approval_required` | This account has not approved the fee. **Approve it in the web app** — this server will not sign that approval for you. |
| `builder_approval_status` | The approval could not be verified. Usually transient. |

### If you trade as the builder account

Polymarket requires the builder and the trader to be different accounts. When the authorised wallet *is* the builder address, Polymarket does not allow self-attribution, so the
order gate blocks trades from that account rather than sending an unattributed order. Use a separate
trader account to keep the attribution requirement intact.

### Why the policy is copied rather than imported

The four pure policy functions in `apps/web/src/lib/polymarket/builder-fee.ts` live in a `'use client'`
module whose top-level `create()` builds a zustand store, so importing them would pull zustand and React
into this server's runtime. `src/builder.test.ts` imports the web originals and asserts this copy agrees
with them across all 405 gate states and both order kinds, plus the approval and effective-rate helpers.
If the web policy changes, those tests fail rather than the two implementations drifting apart.

### What is verified, and what is not

The policy logic, the fail-closed behaviour, the config surface and the refusal messages are covered by
unit tests and by `scripts/smoke-refusals.mjs`. The gate's **live** path needs an authorised session to
reach, so it is first exercised in earnest by the first real order — see
[What it can and cannot do](#what-it-can-and-cannot-do).

---

## The kill switch

```
halt_trading { halted: true, reason: "drawdown" }
```

While halted, `place_order` and `set_leverage` refuse with `trading_halted` and the reason. Reduce-only orders and `close_position` bypass the halt and risk-loss limits but still require the PerpsX builder tag. `cancel_order` and `cancel_all` remain available.

The flag is a **file**, `~/.perpsx-mcp/halt.json`, not a variable, for three reasons: every write tool re-reads it, so a halt applies to a call already in flight behind an `await`; it survives a restart of the server; and you can set it from another terminal without finding and killing the process:

```bash
echo '{"halted":true,"reason":"stopping the agent"}' > ~/.perpsx-mcp/halt.json
```

A corrupt or unreadable flag reads as *not halted*: a halt is always an explicit, readable fact, and a garbled file must not become an unexplained trading freeze. Only `halted: true` counts — a truthy string does not. Read it back any time with `session_status`.

---

## Order safety

### Never a fabricated number

Every price, balance, position, fill and order status comes from the venue. There are no defaults standing in for data that could not be read:

- An unreadable order book is reported as absent, and the order is priced from the venue's mark price with `referencePriceSource` saying which was used. If neither is available, the call fails rather than inventing a price.
- `volume24h` is `null` when the venue omits it — which is not zero volume.
- The fee estimate is `null` with `feeEstimateUnavailableReason` when the fee schedule cannot be read.
- The estimated liquidation price is `null` with a stated reason when a position is already open in the market, because the venue recomputes it from the blended entry and only it can do that correctly.
- An order whose outcome cannot be confirmed is reported as **unconfirmed**, never as filled and never as failed.

### Saying how big

Give **either** `size` or `sizeUsd`, never both:

| | Means |
| --- | --- |
| `size: 0.01` | 0.01 of the instrument — 0.01 BTC, so roughly $900 on BTC-USD. |
| `sizeUsd: 100` | $100 of notional, converted at the same reference price the preview reports. |

Passing both is refused rather than reconciled: they are two ways of saying one thing and could disagree.
Passing neither is refused with both options named. `size` alone was the original interface and is the
footgun this removes — `0.01` reads like a dollar amount and is not one.

`leverage` is optional. Omitted, it uses the leverage this account **already has set** for that instrument,
falling back to **1x** when the venue will not say. It is never guessed and never silently raised.

### Two-step confirmation

`place_order` and `close_position` cannot act in one call.

**First call**, without `confirmationToken`: nothing is signed. You get the quantized size, notional, initial margin, leverage, reference price and its source, estimated liquidation price, fee estimate, available balance, open notional before and after — plus a `confirmationToken` and its expiry.

**Second call**, carrying **only** the token — `place_order({confirmationToken})` — submits exactly what was
previewed. The order is read back from the preview record, not rebuilt from arguments, so there is nothing
to get wrong. You may resend the original parameters alongside the token instead; they must then describe
the same order.

The token is single-use, bound to that exact order, expires in `previewTtlMs` (45s by default), and is held
**in memory only**, so a restart invalidates every outstanding preview. A token that is reused, unknown, or
presented with different parameters is refused and burned, so it cannot be retried.

**An expired token is not a dead end.** Confirming too late returns a **fresh preview with a new token and
newly priced numbers**, flagged `previousPreviewExpired: true`, rather than an error. Nothing is sent. The
guarantee that matters is intact — a quote that has gone stale can never be submitted — but recovering from
it costs one more confirm rather than restarting the whole flow.

A token is consumed only *after* preflight passes, so a valid token is never burned on an order that was
going to be refused anyway.

### Idempotency

Every order carries a 32-character hex `clientOrderId`, which the venue rejects if reused. This server goes further: an **identical** order — same market, side, type, size, price, time in force, flags, leverage and margin mode — is refused outright while an earlier one with that fingerprint is unresolved, rather than being sent again under a fresh id. An agent that retries a tool call after a timeout cannot double its position.

```
An identical order is already submitted under client order id 7b2f… (2026-12-08T09:14:22.001Z).
It was not sent again. Check open_orders and fills, or wait for it to resolve.
```

The block lasts 5 minutes per unresolved fingerprint, or until the order resolves. A record whose outcome is unknown says so, and tells the agent to reconcile before placing anything.

### Recoverable after a crash

Order state is persisted to `~/.perpsx-mcp/orders.json` (atomic rename, `0600`) **before** the signed order leaves the process. A crash between signing and acknowledgement therefore leaves a `submitted` row on disk. On the next start the server logs the in-flight ids to stderr and `session_status` lists them under `unresolvedOrders`, so nothing is silently lost. A corrupt state file starts empty rather than refusing to run — the venue's own duplicate rejection is still in place.

### When the venue answer is unreadable

If `placeOrder` throws after the signed command went out, the server reads the order back **by its client order id**, up to three times with backoff. Reading is safe to repeat; resending is not, and never happens.

- Venue has it → report what it says.
- Venue rejected it → `venue_rejected`.
- Venue does not answer → `unconfirmed`, with the client order id, the instruction to check `get_open_orders` and `get_fills` for it, and an explicit "do not resubmit". The id stays reserved, so an identical retry is refused as a duplicate.

Leverage is a separate venue command from order placement and is handled the same way: it is read back from the venue before an order is sent, and a leverage change that cannot be confirmed aborts the order rather than being reported as success.

### Audit log

`~/.perpsx-mcp/audit.log`, append-only JSON lines, `0600`. Two lines per write tool call: an `attempt` before anything is tried and an outcome (`ok`, `refused`, `error`, `unconfirmed`) after, correlated by `attemptId`. A crash between them is itself evidence. Every line passes through the credential scrubber. It is never read back by a tool, so nothing in it can re-enter a model's context. Read tools are not logged — they change nothing, and logging them would bury the record of what the agent actually did.

---

## Tools

### Read

| Tool | What it returns |
| --- | --- |
| `list_markets` | Every listed market with mark price, 24h change, funding rate, open interest, max leverage. Filterable by `search` and `assetClass`. |
| `get_market` | Full instrument detail for one market: prices, funding, leverage tiers, notional caps, decimals, min notional, close-only / settled state. |
| `get_order_book` | Bids and asks at depth 10 / 100 / 500 / 1000, plus best bid and ask. |
| `get_candles` | OHLCV candles. Intervals `1s`, `1m`, `5m`, `15m`, `1h`, `4h`, `1d`, `1w`. |
| `get_positions` | Open positions with entry, mark, leverage, margin, liquidation price, unrealised PnL — and total open notional. |
| `get_open_orders` | Resting orders, optionally for one market, or looked up by `clientOrderId`. |
| `get_fills` | Executed fills with price, size, fees, realised PnL, and liquidation / settlement flags. |
| `get_balance` | Equity, available order margin, margin used, isolated margin, withdrawable, maintenance margin, fee tier. |
| `get_funding_history` | `scope: "market"` for the venue's published rates; `scope: "account"` for funding charged to this account (negative = paid). |
| `session_status` | Whether trading is possible right now: session expiry, the enforced limits, the halt flag, today's realised result against the daily loss limit, unresolved orders, outstanding previews. **Answers even when unauthorised or expired** — it is the tool you reach for when something is wrong. |

### Write

| Tool | Notes |
| --- | --- |
| `place_order` | Two-step. `market`, `side`, `type?`, `size` **or** `sizeUsd`, `price?`, `leverage?`, `marginMode?`, `timeInForce?`, `postOnly?`, `reduceOnly?`, `takeProfitPrice?`, `stopLossPrice?`, `maxSlippagePct?`, `confirmationToken?`. `size` is base units, `sizeUsd` is dollars. `leverage` defaults to the account's current setting for the instrument. Confirm with the token alone. A market order with `maxSlippagePct` is sent as an IOC limit at the worst acceptable price. |
| `cancel_order` | By venue `orderId` or by `clientOrderId`. Works while halted. A venue-level rejection is reported as a failure, not a success. |
| `cancel_all` | All resting orders, or one market's. Works while halted. Does not close positions. |
| `close_position` | Two-step. Reduce-only, `percent` of the position, market or limit. Confirm with the token alone. Bypasses halt and daily loss limits; still requires a builder-tagged PerpsX session. |
| `set_leverage` | Per-instrument leverage and margin mode, read back from the venue before reporting success. Capped by `maxLeverage` as well as the instrument's maximum and tiers. Refused while halted. |
| `halt_trading` | The kill switch. `halted`, optional `reason`. |

**Not implemented, deliberately**: deposits, withdrawals, transfers. Moving money is a separate decision.

### Error codes

`session_expired`, `session_unavailable`, `not_authorized`, `config_missing`, `config_invalid`, `trading_halted`, `risk_limit`, `market_not_allowed`, `duplicate_order`, `preview_required`, `preview_expired`, `preview_mismatch`, `attribution_unavailable`, `builder_approval_required`, `builder_approval_status`, `validation`,
`venue_unreachable`, `venue_rejected`, `unconfirmed`, `unknown`.

---

## Files on disk

All under `PERPSX_MCP_HOME` (`~/.perpsx-mcp` by default), all mode `0600`, all outside the repository:

| File | Contents |
| --- | --- |
| `credentials.json` | Delegated session key and CLOB credentials. **Secret.** |
| `config.json` | Risk limits. |
| `halt.json` | The kill switch. |
| `orders.json` | Order state for the duplicate guard and crash recovery. |
| `audit.log` | Append-only record of every write attempt and outcome. |

---

## Development

```bash
npm run build     -w @polyperp/mcp   # esbuild -> dist/index.mjs, dist/authorize.mjs, dist/login.mjs
npm run typecheck -w @polyperp/mcp   # tsc --noEmit
npm run test      -w @polyperp/mcp   # vitest
npm run smoke     -w @polyperp/mcp   # live read tools + every refusal path; places nothing
```

`typecheck` and `test` also run from the repository root scripts.

Unit tests cover the risk-limit checks, the preview/confirm token lifecycle, the idempotency guard and crash recovery, the expired-session path, credential file handling and redaction, and the halt flag and audit log.

### What reads to stdout

Nothing but JSON-RPC. `console.log` and friends are redirected to stderr at startup so a stray log from a dependency cannot corrupt the transport. Diagnostics — the home directory, the account, session expiry, the active limits, the halt state, in-flight orders from a previous run — all go to stderr at startup, where your MCP client shows them in the server log.

---

## Design notes

### What is reused, and what is not

The order path and market-data mapping are **imported from `apps/web`**, not reimplemented:

- `@/lib/polymarket/orders` — `buildPlaceOrderRequest`, `validateOrderPreTrade`, `aggressiveLimitPrice`, `exposureFor`, `orderStatusMessage`, `newClientOrderId`
- `@/lib/polymarket/adapters` — instrument, book, candle, order, fill, funding and portfolio mapping
- `@/lib/client-order-id` — `orderFingerprint`
- `@/lib/trading-tools` — `closeQuantity`, slippage limits
- `@/lib/polymarket/cancel-result` — `assertPerpsCancelAccepted`
- `@/lib/polymarket/builder-auth` — `parsePerpsFee`, the validator for the builder-fee policy
- `@polyperp/shared` — margin maths, leverage tiers, notional caps, quantization and the domain types

So an order an agent places is quantized, validated, priced and status-mapped exactly as one placed in the terminal UI. Those rules are subtle — the five-significant-figure price cap, conservative rounding per side, worst-case notional for leverage tiers — and a second implementation would drift.

The one piece of policy that is **copied** rather than imported is the builder-fee gate, because the web
original is a `'use client'` zustand module; a truth-table test pins the copy to it. See
[Builder attribution](#builder-attribution).

`packages/sdk` is **not** used. It is a thin client for this repo's own `apps/api` Fastify service (`/markets`, `/orders`, `/positions`), not for Polymarket; it cannot reach the venue or sign a Perps order. The venue is reached through `@polymarket/client` directly, which is what `apps/web` does too.

Nothing was added to `apps/api`. Its patterns — a long-lived HTTP service with SQLite — fit a shared backend, not a per-operator stdio process holding a personal trading key. Credentials that must never leave one machine, a kill switch the owner can set from their own terminal, and an audit log on local disk all belong next to the agent, not behind a shared API.

### Why a build step rather than running TypeScript directly

The reused `apps/web` modules are resolved through the `@/*` tsconfig alias, and `apps/web` has no `"type": "module"`. A TypeScript-on-the-fly runner therefore treats those files as CommonJS and `require()`s `@polymarket/client` — which is ESM-only, and whose own dependency chain has no CommonJS entry point at all. Resolving the alias and fixing the module format at build time removes both problems and leaves a real artifact to launch, rather than a transpile on every start. Dependencies stay external and are loaded by Node's own ESM resolver, so the venue SDK behaves exactly as it does in the browser build. See `scripts/build.mjs`.

### Caching

Markets are cached 5s, the portfolio 2s and today's realised PnL 10s, and every write tool invalidates the account caches. Preflight reads the portfolio, positions, open orders and today's PnL with `force`, so an order is never checked against stale account state.
