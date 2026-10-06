# DevRel Meeting Brief

Read this once before the meeting. It is written to be used, not admired.

---

## 1. The 30-second answer

> "PerpsX is a trading terminal for Polymarket Perps. Users connect a wallet, we open a
> session against **their own Polymarket account**, and they trade your order book from
> our interface. We hold no collateral and match no orders. We're going through the
> Builder Program so our volume is attributed to us."

If they only remember one thing, make it this: **we audited our integration against your
spec and found five places where we were wrong.** That is the sentence that separates us
from every other team that wired up the SDK.

---

## 2. Tech stack — the real one

| Layer | What we use |
| --- | --- |
| Frontend | Next.js 15 (App Router), React 19, TypeScript 5.7 |
| Styling | Tailwind v4 (CSS-first, no config file), Inter + JetBrains Mono |
| Polymarket | `@polymarket/client` **0.12.0**, `@polymarket/bindings` |
| Chain | viem 2.x, Polygon mainnet |
| Wallet / auth | Privy (wallet login, embedded wallets for users without one) |
| State | zustand (app state), TanStack Query (server state), valtio |
| Charts | lightweight-charts |
| Hosting | Vercel |
| Errors | Sentry — **off by default**, opt-in, with address and secret scrubbing |
| Tests | Vitest in `packages/shared` — margin, precision, risk tiers, contrast |

**Monorepo:** npm workspaces. `apps/web` (the product), `packages/shared` (the maths and
types, tested). ~20k lines of TypeScript.

**No backend holding user data.** No database, no user store. The only server routes are
four thin ones: builder signing, builder status, relayer status, and a disabled relayer
stub. Everything else is the browser talking to `api.perpetuals.polymarket.com` directly.

### Say this before they find it

The repo also contains `apps/api` (Fastify + SQLite), `packages/sdk`, and `contracts/`
(`CollateralVault.sol`, `MockPUSD.sol`). **These are dead** — leftovers from an earlier
prototype where we built our own matching engine before Perps launched. Nothing in the
web app imports them. If they browse GitHub they will see a matching engine and Solidity
contracts and wonder what we are doing; get ahead of it: *"that's an old prototype we
haven't deleted yet, the real product talks to your API directly."*

---

## 3. How it works — the part they will probe

**Session model.** `createSecureClient({ signer })` → `openPerpsSession()`. We
deliberately **omit the `wallet` parameter** so the SDK resolves the user's real
Polymarket account wallet. Passing the signer's own EOA would opt into trading as a bare
EOA — a user with an existing Polymarket account would connect and see an empty account,
and deposits would fund the wrong wallet. **We had this bug and fixed it.** Mentioning it
shows we understand the account model rather than copy-pasting the quickstart.

Credentials are keyed off the **resolved account wallet**, not the signer, because one
signer can control several Polymarket wallets. Sessions last 7 days; we surface the
resolved account address and wallet type in the header so a user can confirm which
account they are about to fund.

**Order path.** Instrument metadata → client-side validation (precision, risk tiers,
notional caps, margin) → `session.placeOrder()`. We validate before submitting so the
user gets an inline message instead of a round-trip rejection.

**Data path.** REST for instruments and portfolio, WebSocket subscriptions for book,
trades and candles.

---

## 4. Why they should take us seriously

We read the whole Perps specification and checked our implementation line by line. Five
defects, all shipping, none throwing an error:

1. **Maintenance margin hardcoded at 5%.** Spec: `MMR = 0.5 / maxLeverage`, per market.
   Our liquidation price was wrong on every market not at 10x — and wrong in the
   conservative-looking direction, so it would never have generated a support ticket.
2. **Order budget read from `withdrawable`.** That subtracts the 10%-of-notional
   *withdrawal* floor, which doesn't gate opening a position. We refused valid orders on
   funded accounts, worse the higher the leverage.
3. **No 5-significant-figure clamp.** `97500.12` passes `price_decimals: 2` and has seven
   sig figs. Every BTC limit above 99,999 was rejected with no explanation.
4. **Signed requests retried on 503.** Re-invoking the SDK mints a new signature, salt and
   timestamp — a second valid request. Deposits and withdrawals could double-apply. Your
   error docs warn about exactly this; we were not reading them carefully enough.
5. **Funding labelled 8h.** It's hourly. Carry cost understated 8x, including on our
   public FAQ.

**The useful framing:** your spec is correct and public. The point is that implementing it
correctly is harder than it looks, most integrators will get these wrong, and the failures
are silent. If that's useful to you, we'll publish the write-up.

---

## 5. What we want from them

In priority order:

1. **Verified builder tier.** We're capped at 100 relayer transactions/day. That is a hard
   ceiling on any real launch. Verified is 10,000. This is the single most valuable thing
   they can give us and it costs them nothing.
2. **Help wiring attribution.** Honest status below — we'd rather ask than guess.
3. **Early access to gated features.** TWAP, trailing stops, builder codes, position
   share-cards are deployed and switched off. We want to be ready the day they open.
4. **Feedback on the audit.** If our reading of any of the five is wrong, we want to know.
5. Grants / ecosystem support, if that conversation is open.

---

## 6. Own these before they find them

**Attribution is not wired.** `builderAttributionAuth()` has zero callers. The signing
route, credentials and HMAC plumbing all exist; what's missing is the wiring. A previous
attempt attached the builder apiKey to the secure client, which threaded `authorize()`
headers into the **WebSocket session handshake** and broke trading entirely — browsers
can't send custom headers on a WS upgrade.

**This is our best question for them:** *"What's the right way to scope builder
attribution so it doesn't reach the Perps WebSocket handshake? We think it needs a
separate REST-only client — is that the intended pattern?"* That question makes us look
like we debugged it properly, which we did.

**No meaningful usage yet.** Don't inflate it. "We've been heads-down on correctness; we
wanted the numbers right before we drove traffic to it" is a good, true answer.

**Not audited externally.** Our own audit is not a third-party audit. Say so.

---

## 7. Demo script

**Show, in this order:**
1. `/markets` — 88 markets streaming live
2. `/trade/6` — order book, the trade panel, the risk numbers
3. Keyboard trading — `B`/`S`, `1`–`4`, `?` for the shortcuts overlay
4. The session indicator showing the **resolved Polymarket account address**

**Do NOT demo deposits or withdrawals.** Those paths changed recently and have not been
tested against a live 503. Don't move real money in front of an audience.

**Before you open the laptop:** check free disk space. The dev server returns 500 on every
route when the disk fills, which happened during development. `df -h` and keep a few GB
free. Also run `npm run build` *before* the meeting, never during — it clobbers the
running dev server's `.next` and every route 404s.

---

## 8. Questions they will ask

**"Are you custodial?"**
No. Collateral stays in the user's Polymarket account. We never hold keys or funds. If we
go offline, positions are untouched and manageable on polymarket.com.

**"How do you make money?"**
Builder Program fee on routed volume. Zero today — we want attributed volume and a
leaderboard position before we charge anything.

**"What's your volume?"**
Nothing attributed yet, because attribution isn't wired. That's our top priority.

**"Why not just use our interface?"**
We're not competing with it. Yours is tuned for prediction markets and retail. We're
building for people who want depth, risk tooling and keyboard execution — and for market
makers, who currently have no way to see their rewards score.

**"What's next?"**
Attribution, then the maker rewards dashboard. $75k/day is being distributed by a
published formula and nothing shows a maker their score, uptime or projected share.

**"Do you need the V2 migration?"**
No — V2 is a CTF/prediction-markets change: position tokens, ExchangeV3, split/merge/
redeem. We're Perps-only; every SDK call we make is a Perps call. *(This is a good one to
answer crisply — it shows we understand the product-line split.)*

---

## 9. One-line close

> "We've done the unglamorous part. Help us get Verified and we'll bring you volume."
