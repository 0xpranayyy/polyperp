## 2026-11-06 — Markets v3 release
- Added an opt-in Markets v3 experience with live sortable views, responsive filters, market details, and selected-market history. The feature flag defaults off; activation is controlled separately.
- Updated Polymarket's client to handle current venue instrument categories and corrected market feed seed recovery.

# Changelog

## 2026-12-09 — Explain full Polymarket session limit (deployed)
- Recognize `proxy_limit_reached` through wrapped SDK errors and show clear steps to sign out an unused Polymarket trading session. Automatic cleanup still only removes expired or older PerpsX sessions; it does not revoke live sessions from other apps.
- Verification: focused session/error tests (13/13), changed-file ESLint, and `git diff --check` pass. Merged as `b1bd60916b5112c188ba5d3e2362c9af100f2382`; Vercel Production deployment `dpl_9giYBkbeWDtkmketCW1w1hFh2wSL` is READY and aliased to `www.perpsx.site`.

## 2026-12-09 — Improve interface readability
- Set a consistent 13px utility and 15px secondary type scale, and raise the smallest market labels, APR, leverage badges, mover values, and explanatory copy for easier scanning. Dense price and position data stays compact.
- Verification: web ESLint and `git diff --check` pass. Local production build is blocked by missing shared-install dependencies (`@vercel/analytics` and Tiptap); Vercel Preview validation is pending.

## 2026-12-09 — Session restore and account menu polish
- Reuse the same account when preparing and restoring a Polymarket session, avoiding a second SecureClient and unnecessary repeat authorization when the SDK would otherwise choose a different default account. Builder attribution remains mandatory for every order.
- Refined the wallet dropdown with clearer Trading and Account groups, compact wallet status, active-page states, and a viewport-bounded scroll area.
- Verification: full web suite (653/653), full web ESLint, and `git diff --check` pass. A signed-in wallet flow and live trade have not been exercised.

## 2026-12-09 — Explain builder-account trading restriction
- If the connected Perps account is the PerpsX builder account, show a clear instruction to switch accounts instead of offering a retry that can never succeed. Polymarket requires the trader and builder accounts to differ; orders remain blocked on the builder account.
- Verification: pending.

## 2026-12-09 — Fix builder session verification timing
- Wait for the Polymarket Perps SDK connection handshake before checking the session's resolved builder attribution. Share that connection with the trading event stream so the verification fix does not open a duplicate WebSocket; orders remain blocked unless approval and attribution are confirmed.
- Verification: focused builder/session/error tests pass (31/31), full web suite passes (651/651), web ESLint and `git diff --check` pass. Preview and production release pending.

## 2026-12-09 — Order attribution recovery
- Added a manual, no-order verification retry to the trade ticket. Approval lookup failures and stale PerpsX trading connections now have distinct safe guidance; a missing fee approval opens the consent flow. Every order remains blocked unless approval and builder attribution are confirmed.
- Verification: web lint passes; focused builder/error tests pass (18/18); full web tests pass (649/649). The web typecheck remains blocked by existing missing analytics/editor packages and a funding type mismatch, with no changed-file diagnostics.

## 2026-12-09 — Restore a clear builder-approval path for every order
- The Polymarket Perps SDK resolves a positive builder tag from positive saved fee approval. PerpsX now lets every order type, including reduce-only closes, reach the explicit fee-approval prompt when consent is missing; orders remain blocked until approval and the builder tag are verified.
- Updated trading settings, fee disclosures, rewards copy, and safe order guidance to state that approval applies to every attributed order and the fee is charged only on fills.
- Verification: full web tests (649/649), full workspace typecheck, web ESLint, and `git diff --check` pass. Vercel Preview and Production builds passed.

## 2026-12-09 — Remove duplicate footer action
- Removed the wallet/terminal CTA strip from the full footer because it duplicated the primary navigation action. Footer navigation, market status, and risk/legal information remain available; sign-in stays in the header and trading flows.
- Verification pending deployment.

## 2026-12-09 — Footer and order-copy release verification
- PR #89 merged as `1dfe4207ddd5f895e71f389bd3802fb29aa8c717`; guarded Production deployment `dpl_55Frs6Cj9pPKL9SFavSGC5PzqLsm` is READY on the official domains. The production build generated 53 pages; `/`, `/api/health`, and `/api/builder/status` return 200. The live homepage contains the compact footer without the oversized market wordmark.
- Full web tests (649), ESLint, and the Vercel Preview/Production builds passed. GitHub CI and dependency-audit runners failed before starting any steps due account billing; no trade or wallet signature was used.

## 2026-12-09 — Footer cleanup and clearer order errors
- Replaced the oversized market-striped footer wordmark and decorative contour background with a compact PerpsX brand lockup, simpler link groups, and restrained dark styling. The footer action now waits for account readiness and changes from wallet connection to opening the terminal when signed in.
- Replaced internal builder-attribution failure details with a clear “Order not placed” message, a plain explanation, and next steps. The trading gate remains fail-closed; no order was sent.
- Verification: focused copy tests (3/3), full web tests (649/649), web ESLint, and `git diff --check` pass. Local production build could not complete because this isolated checkout lacks optional analytics/Tiptap dependencies and ran out of disk during compilation; deployment build remains to verify.

## 2026-12-08 — Restore full homepage footer
- Render the full footer directly after the market homepage and retain one footer instance on `/`. Restore the contour artwork used by the full footer.
- Verification and production release pending.

## 2026-12-08 — Market-first homepage
- Set the homepage to the live perpetual markets directory, open it in the market card view, and keep the product explainer and FAQ at `/learn`. The old `/markets` path permanently redirects to the homepage.
- Point market navigation, footer links, and the sitemap at their canonical routes. Stream supplemental market directory data separately from the interactive market view.
- Verification: Vercel Preview and Production builds passed; web ESLint and `git diff --check` pass. Production deployment `dpl_5dCPYQdCEjFhWEL4rY51QePbscGN` is READY. The official homepage, `/learn`, and `/api/health` return 200; `/markets` permanently redirects to `/`. GitHub CI jobs did not start because the account is locked due to a billing issue.

## 2026-12-08 — Footer and mandatory trade attribution
- Reworked the full footer and wallet sign-in guide with clearer type, dividers, stronger contrast and consistent controls.
- Enforced PerpsX builder attribution on every web and MCP order, including reduce-only orders. Fee approval is required for opening or increasing exposure; an attribution outage pauses all order submissions, while order cancellation remains available. Updated the affected fee, rewards, privacy and error guidance.
- Verification: web ESLint and focused attribution tests (24/24) pass; MCP typecheck, build and tests (120/120) pass. Local visual review was blocked by the isolated checkout's missing Privy app ID; web typecheck remains blocked by existing TipTap and card-onramp/viem dependency errors.

## 2026-12-06 — Builder receipt reporting accuracy
- Added 90-day, 1-year, and all-retained views to the private admin receipt report. Receipt windows now exclude future-dated rows, show retained-history bounds, and identify when Polymarket’s 90-day source backfill cannot certify older coverage.
- Kept saved receipt figures visible during collector outages while clearly marking incomplete coverage. Financial amounts and official-summary reconciliation now use exact decimal values; invalid or inconsistent summaries are not reported as reconciled.

## 2026-12-02 — Trading terminal density and framing
- Expanded the trading workspace to use the available screen width, gave the chart and market panels more room, and tightened panel spacing, borders, control corners, and order-book row dividers for a clearer terminal layout.

## 2026-12-01 — Location check accuracy
- Polymarket’s live geoblock result now decides order eligibility when it is available, avoiding false positives from mismatched edge geolocation. Provider outages still block new exposure, and published close-only behavior remains enforced. Refreshed the mirrored policy and made the location notice clearer. Root typecheck and ESLint pass; `git diff --check` passes. The local Next.js build lacked `NEXT_PUBLIC_PRIVY_APP_ID`, while Vercel Production completed successfully as `dpl_9WKumRjDTkCXqADpKN3fjPUxjGEm`. The official domain, `/api/health`, `/api/geo/status`, and `/markets` returned 200. No tests were run.

## 2026-12-01 — Remove stale beta labels from Rewards and Wallet
- Removed the Rewards beta-invite card and outdated beta wording from referral sharing and recovery-only wallet messaging. Kept the server-side access gate intact: opening public access still depends on the audited launch-mode setting in the production database. Focused bridge/beta tests passed (62), ESLint and `git diff --check` passed, and Vercel production build/type validation passed with the existing optional Privy/Farcaster warning. Deployment `dpl_9hYNE35iS51mFAqRWqqrTBpZHvNQ` is READY and aliased. `/`, `/markets`, `/api/health`, and `/api/status` returned 200; health components report operational. Anonymous `/wallet` and `/rewards` redirect to sign-in as expected. The database access mode was not changed or verified in this release.

## 2026-12-01 — Stronger account page framing
- Added a shared divider under page headers, grouped Profile account metrics into one aligned panel with column rules, and changed desktop Settings to a labeled vertical section rail while retaining horizontal mobile tabs. Updated the builder-fee gate test to explicitly include the tagged session required by current order-gating behavior. Full web suite passes (611 tests), ESLint and `git diff --check` pass. Local typecheck was blocked by the shared checkout's dependency mismatch; Vercel's clean production build passed type validation and generated all 52 pages. Deployment `dpl_ArhpbpyFVdzfFqufv2YyWZ6acK8u` is READY and aliased. `/`, `/markets`, `/api/health`, and `/api/status` returned 200; anonymous `/profile` and `/settings` redirect to sign-in as expected. Existing optional Privy/Farcaster module warning remains. Browser visual review was unavailable.


## 2026-12-01 — Recover new orders after builder status blips
- Builder status fetch failures no longer persist in the browser cache. Before sending new exposure, PerpsX retries attribution status and reopens the existing session with its builder tag if needed; it keeps new orders blocked until the tagged session is confirmed. Close/reduce-only orders remain available.

## 2026-12-01 — Complete legacy Rewards receipt migration
- Safely backfill receipt IDs on existing Rewards fills during migration, briefly removing and restoring the append-only row trigger within the same locked transaction so historical business data remains protected outside the migration.

## 2026-12-01 — Upgrade legacy builder fingerprint table
- Added an in-place compatibility upgrade for the earlier v16 fingerprint table before migration 20, copying attribution dimensions from matching existing KOL records and preserving unmatched fingerprints.

## 2026-12-01 — Resolve KOL table through database search path
- Tightened the legacy schema repair to inspect the exact `kol_attributions` and `kol_links` relations resolved by Postgres, covering installations where `current_schema()` is not the schema containing those tables.

## 2026-12-01 — Repair legacy KOL schema before Rewards migrations
- Added a safe startup compatibility step that adds the missing `kol_attributions.campaign_id` field and backfills it from existing KOL links before pending migrations run. This unblocks beta session/auth and team activity queries on older databases.

## 2026-12-01 — Stable Markets first paint
- Fixed the production Markets v3 route to use its cached server market snapshot during initial render, preventing the full table from collapsing into loading state while the live feed hydrates.

## 2026-11-30 — Public access and receipt backed Rewards
- Removed stale private beta copy from public access and Rewards surfaces, hid invite codes in public mode, keyed Rewards fills by Polymarket earning receipts, and made tier multipliers advance when a batch crosses a threshold. Rewards accepts only authenticated builder receipts; production deploys explicitly target the existing `perpsx` Vercel project. Owner approved the opt in 0.03% builder fee; the Production setting remains off until the updated release is deployed.

## 2026-10-26 — Landing hero redesign
- Reworked the landing hero around a live market ticker, deterministic market-line artwork, refreshed copy and calls to action, and a live terminal preview. Market prices, 24-hour statistics, candles, and order-book values continue to come from the existing venue feed path.
- Added reduced-motion support, accessible chart status text, responsive layouts, and tests for deterministic artwork and sparse chart data.

## 2026-10-26 — Reconciled Production release
- Merged PR #10 onto the latest `master`, including the deployed mobile order-submission hotfix and the pending workspace updates for mobile account recovery, session restoration, dashboard data provenance, order history, terminal layout, and landing-page copy.
- Moved positions, open orders, and order history directly below the chart in the trading workspace; removed the generic hero eyebrow and supporting copy.
- Added a guarded Production deploy command that checks the pushed release commit includes both the latest `master` and current Production Git revision.
- Deployed from merged `master`; Vercel build completed and the apex, `www`, Vercel app, and health endpoint returned 200. The generic hero copy is absent on the live homepage.

## 2026-10-26 — Search indexing and crawl controls
- Updated the homepage title and description, made invite URLs with redeemable codes `noindex` with a code-free canonical, and kept gated account/Rewards pages out of search results.
- Let crawlers read page-level `noindex` rules while continuing to disallow APIs; rebuilt the sitemap from reachable public pages and removed invented modification dates.
- Fixed account erasure when a beta user owns multiple referral codes; each disabled code now receives a unique irreversible tombstone hash.

## 2026-10-26 — Admin analytics accuracy
- Aligned Activity charts and totals to complete UTC windows, clarified reported-versus-verified metrics and retained-history limits, used the same event source for Rewards volume, and gated builder-receipt totals on active attribution plus fresh, caught-up indexing.

## 2026-10-26 — Builder fee approval persistence
- Fixed repeat Builder fee prompts after refresh: an existing approval cap now covers any lower current fee, as Polymarket specifies. Order estimates and fee settings show the applicable current rate. Deployed as `dpl_6tmn1GTt9fNVfHyziJYahoZTgfWN`; production build and health check passed.

## 2026-10-26 — Mobile order submission hotfix
- Deployed as `dpl_EKpKUyQnYjRX9qaoxWtAP2ouQ2xJ`. Client order IDs now use secure Web Crypto on wallet browsers without `crypto.randomUUID`, and rapid repeat taps cannot enter order submission twice. The isolated Vercel build and public/protected-route smoke checks passed; signed-in mobile wallet trading still needs live-device verification.

## 2026-10-25 — Team dashboard render reliability
- Fixed the Activity overview crash caused by an invalid date/time formatter option combination; malformed or missing timestamps now render a safe status.
- Added dashboard and per-panel error boundaries so a client rendering exception is reported and contained instead of replacing the whole Team dashboard.
- Verified with web typecheck, lint, optimized production build, and `git diff --check`.

## 2026-10-25

- Deployed the three-invite private beta update to Production as `dpl_J2zcXxcY3xVrS7iVQ53JJQjCaHRS`. Active beta users receive three separate single-use invite links in Profile; operators can issue tracked KOL batches. Access remains invite-only. Production build, route smoke checks, and anonymous API protections passed; signed-in operator/profile checks remain pending.

- Deployed mobile session recovery to Production as `dpl_VQAPcT2hYw1jpTsy9rZdegyuHcAZ` from commit `7c53fbc`. Wallet providers are no longer rebuilt during pending signatures, timed-out session checks have a safe retry state, and optional builder-status lookups cannot block approval. Public route and access-gate smoke checks passed.

## 2026-10-26

- Fixed returning Perps accounts being routed into wallet setup on refresh when the signer registration lookup disagreed with the saved account credential. Saved credentials are now validated first; Production deployment `dpl_Cc7jbz9skZHppqRhKmSApu3Je5Bu` passed build and health checks.

- Deployed the repeated trading approval refresh fix to Production as `dpl_9Xb6yXekrviYzK1JaZcsAqJ6CdhY`. Trading credentials now persist in encrypted browser storage and are validated before session restoration; a session is not marked ready until its credential is safely saved. Production build and health check passed. Real signed-in wallet/mobile refresh verification remains pending.

- Deployed directly to Production as `dpl_DBNffV94QBWUPrQmUUqNfmouD2p1`: removed the hero’s “Polymarket Perps” eyebrow and generic feature sentence, plus the “Browse markets without a wallet” footnote. Kept the headline, market categories, and clear entry/browse actions.
- Deployed directly to Production as `dpl_DBNffV94QBWUPrQmUUqNfmouD2p1`: corrected the terminal layout so the chart and order book share the desktop workspace, activity sits directly below them, and the order ticket/advanced orders do not determine activity placement. Team dashboard order, fill, volume, and funding figures are labeled as PerpsX reports rather than venue- or ledger-confirmed. Share cards use a verified public Polymarket username when available, otherwise a shortened PerpsX signer address, with a hide-identity option.
- Fixed a false “Approval needed” state during page refresh by keeping the navbar in “Checking session” until wallet access and saved trading credentials have been verified. Real authorization failures remain actionable. Merged as `328c922` and deployed to Production as `dpl_9qVwnCoSR9StCPLFztxQCBHwUV1N`.
- Fixed explicit Polymarket session renewal so a valid existing credential is preserved until its replacement opens; a rejected approval or transient failure can now recover on the next refresh. Deployed as `dpl_CJzZcawCE1MCFCf3Vvdqnq9tMD6p`; build, focused regression checks, and public/protected-route smoke checks passed. Signed-in wallet refresh still needs confirmation in a wallet browser.
- Restored Rewards “Invite traders” with the saved Rewards referral code, copy/share links, and backend-persisted sign-up and points totals. Kept Rewards attribution separate from private-beta access codes; Profile now reports beta invite load failures and offers retry. Local only; signed-in desktop/mobile browser verification and Production deployment remain pending.
- Improved first-time and existing Polymarket account setup locally. Perps registration is now checked for every connected signer; registered users keep their remembered account or continue with the confirmed connected account, and an unavailable lookup cannot be bypassed. Deposit Wallet setup verifies the SDK-resolved signer/account identity, distinguishes Perps signup from wallet deployment, and displays safe Builder authorization errors instead of the generic failure message. Not deployed; signed-in mobile verification remains pending.

## 2026-10-25

- Replaced the outdated Rewards referral card with a link to Profile’s private-beta invite codes. Added direct Profile access from the avatar and a dedicated desktop/mobile navigation icon while keeping the account menu and existing referral history intact. Deployed as `dpl_2pbiu74CkFm2pn5eGJBTrjfiqRNz`; build and public-route smoke checks passed.

- Deployed the three-invite private beta update to Production as `dpl_J2zcXxcY3xVrS7iVQ53JJQjCaHRS`. Active beta users receive three separate single-use invite links in Profile; operators can issue tracked KOL batches. Access remains invite-only. Production build, route smoke checks, and anonymous API protections passed; signed-in operator/profile checks remain pending.

- Fixed the Team dashboard crash caused by invalid timestamp-formatting options. Latest page-load time now uses a valid UTC date/time formatter and safely handles missing or malformed timestamps. Local build and lint passed; this hotfix has not been deployed.

## 2026-10-25

- Deployed the isolated full-app UI polish to Production as `dpl_6ZbM8ifDfqFMAm4PcJeu4AXWXtJx`. Standardized shared controls, mobile tap targets, table presentation, and keyboard focus; official-domain smoke checks passed, with the unrelated local Playwright content/data failures recorded in project status.
- Deployed audited Perps statistics and fee/rebate clarifications to Production as `dpl_Cqq6SfFURn7Q7Fh2wLKtS5C63YgU`. Portfolio shows Polymarket-reported open-position value and rolling 7-day volume without implying lifetime volume; Team dashboard fill activity is explicitly marked as browser-reported and unverified; Perps fees are distinguished from outcome-market taker rebates.
- Deployed invite and session improvements to Vercel Production as `dpl_7Cer58gYqQ81j1BrgoNpqQPzZhB8`. Newly generated random invite codes are 12 characters; previously issued codes remain valid. Admitted users return to their requested page after sign-in, and Perps account lookup failures now stop safely for retry.
- Deployed the repeated-session-approval fix to Production as `dpl_5VfLueWg1sr5gjDwuryFcmgLqqza`. Valid saved trading credentials are validated and resumed before any new signature; temporary verification failures offer retry. The release passed Vercel build and public route/API smoke checks; signed-in wallet replay still needs confirmation.
- Clarified the required Polymarket trading-session signature. The isolated release preserved current production dashboard/account features and custom invite controls while excluding the unshipped KOL batch feature and its database migration.
- Added Vercel ignore rules for local SQLite databases and WAL/SHM sidecar files after confirming the deployment dry-run excludes them.

## 2026-10-24

- Deployed optional custom private invite codes to Production as `dpl_GpaQo2tmyYFsJU1zovsTyFz6ujni`; verified the official-domain routes and expected anonymous admin API protection.
- Follow-up Production hotfix `dpl_26tTo4FyJVzJPp7wEpgjQDSJNkEq` restored the admin date-format crash fix and its error boundary while retaining custom invite codes.
- Reduced Team dashboard startup work: the initial summary no longer waits for Polymarket market data, database analytics, health probes, or Sentry. Markets and Rewards analytics load only when their tabs open; health and Sentry load only on System. Heavy dashboard panels are split into on-demand client chunks.
- Deployed cached dashboard analytics refreshes, hidden-tab polling pauses, bounded retention queries, and deferred Portfolio chart loading (`dpl_6oSBvEXdoy2HUV4QXPUm3nYJdiW5`).
- Deployed the Portfolio's live Polymarket fee-tier view and account activity navigation for Positions, Open orders, Funding and History. Promotional taker-rebate amounts and bonuses are not displayed without an authoritative account-specific source.
- Improved the Team dashboard sign-in flow: connect the team wallet directly, then verify dashboard access with a message signature; opening the dashboard no longer starts a trading session.
- Removed the stale site-wide operations notice from the live status banner; trading, wallet setup, and builder-fee controls were preserved.
- Deployed an admin navigation fix that hides the trading-session expiry controls on `/admin`; the live page renders the team-wallet sign-in card without the stale notice or generic error screen.
- Fixed the Production Team dashboard crash caused by invalid `Date.toLocaleString` options. Deployed the isolated release `dpl_CchpF3v9yyfn3H8YTZYJuYJcYjqs`; public routes and health return 200, while unauthenticated admin APIs return the expected 401.

Notable changes to PerpsX. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added
- Added an operator-audited public beta-mode switch. PerpsX now enforces Polymarket's published geographic full-block and close-only policy and checks Polymarket's live geoblock endpoint before orders. Terms/onboarding link Polymarket's Terms; close-only access preserves reductions and cancellations.
- Added a wallet-scoped first-run guide after beta admission. Progress resumes across refreshes; risk and terms acknowledgements remain required, and the guide does not place trades or move funds.
- Added a reusable Polymarket market icon tile with explicit source mappings and an initials fallback across market discovery, selection, ticker, positions, open orders, fills, and order history.

### Changed
- Reduced Neon-backed cron wakeups to every 30 minutes for price alerts and hourly for status history; public status runs a live check when its hourly history sample is stale.
- Refreshed the Markets overview and filter layout, and aligned wallet connect, retry, session approval, and terminal-entry actions to the shared rounded-rectangle style. Kept pills for status and market filter chips.
- Fixed a false “Approval needed” state during page refresh: the navbar now waits for wallet access and saved-session checks, and shows retry state for verification failures. Regression tests and the optimized production build pass.


- Local/unreleased: beta invite redemption now accepts either a code or a copied PerpsX `/invite?code=…` link. The Team dashboard distinguishes available, exhausted, expired, and disabled invite codes; historical `PX-…` codes remain supported.
- Polished shared controls and data tables across the app with consistent states, keyboard focus, responsive horizontal scrolling, and mobile tap targets; preserved the dark/lime visual system and product behavior.
- Hardened trading-session restore with signer-scoped in-flight operations, bounded restore and cross-tab lock waits, stage-aware progress, and a recoverable UI timeout. Retry stays disabled while the original SDK operation is unresolved, preventing duplicate sessions.
- Added activity provenance and identity context to PerpsX operational telemetry, plus server-recorded beta/Rewards events and browser-reported session, funding, order and observed position changes. Dashboard rows display their source; wallet-matched browser telemetry is explicitly not venue verification.
- Added 12-month raw activity retention with anonymous daily aggregates, a protected daily retention job, and updated privacy/runbook disclosures. Team user lists and profile drill-down now require an operator role and are audited.
- Receipt totals are unavailable unless Perps builder attribution is active and the dedicated collector is configured with a fresh, clean REST reconciliation. PerpsX fees remain at zero.
- Team dashboard operators can optionally choose a custom private invite code using 12–32 letters or numbers (hyphens allowed); leaving it blank keeps secure random code generation. Custom codes remain limited-use, expiring, rate-limited and one-time displayed.
- Split slow Team dashboard data into separately authenticated endpoints and load it only when its section is opened. Defer noninitial dashboard panels into separate bundles to reduce initial client work.
- Suppressed the trading-session expiry indicator on `/admin`, where dashboard access uses its separate team-wallet signature flow.
- Removed the stale global operations notice from the Production Edge Config; current operational pause flags were left intact.
- Made `/admin` wallet sign-in actionable and separated it from Polymarket trading-session setup. The dashboard now explains connection and verification states and offers signer recovery.
- Set the PerpsX Perps builder fee to zero and disabled new PerpsX builder attribution. Polymarket's own fees and network costs remain unchanged.
- Paused Rewards trading-volume points and trading-based referral credits during the private beta until fills can be independently matched to the wallet claiming them. The server fails closed, browser syncing is off by default, and existing Rewards records remain unchanged.
- Reuse an unexpired Polymarket trading session when users sign out and back in on the same browser. Renewal is no longer triggered by a background timer; users can renew from the session indicator, or approve a new session after expiry. Added an explicit per-browser revoke action in Settings → Privacy.
- Added the founder wallet to the Production team-dashboard operator allowlist, preserving the previously configured operator. Redeployed the change; `/admin` and health checks pass, while authenticated role verification still requires the wallet’s one-time sign-in.
- Redeployed the current PerpsX workspace to Vercel Production (`dpl_34d5snfCkxUMUKEBhaQh4nZ66AsP`). The build generated all 49 static pages and the official-domain health/admin/invite routes respond; access remains invite-only.
- Deployed the current PerpsX workspace to Production with the invite-only beta, admin access controls, builder attribution analytics, Rewards access/data handling, withdrawal safeguards, market icons, whitepaper page and landing/header updates. Production remains invite-only.
- Replaced the competing connect and launch actions with one consistent **Enter beta** route in the landing header, hero and closing section. It opens the invite flow, where wallet sign-in and invite-code redemption are handled together; market browsing remains the secondary action.

### Added

- Local/unreleased: beta admissions now receive three separate single-use invite codes. KOL campaigns can issue expiring one-use code batches, export codes once as CSV, disable unused codes, and track resulting admissions separately from tracking clicks and Rewards joins. Tracking links alone do not grant access.
- Refined the private invite screen with a separated brand/status hierarchy, a compact market-category overview, and a side-by-side access card at tablet widths so the wallet and code flow is easier to find.
- Deployed the invite-only beta gate to production with verified Privy identity, private invite-code controls in `/admin`, optional controlled referrals and recovery access for revoked users. Production remains invite-only; authenticated invite redemption and operator actions still require a wallet-signing smoke check.
- Extended account data export and deletion to cover beta identity, access entitlement, invite redemption and referral allowance. Erasure removes the Privy link, access, allowance and referral code while preserving pseudonymous redemption receipts and immutable security audit history; both server sign-in cookies are cleared. Requires schema migration 11 before deployment.
- Fixed `/admin` being redirected to the invite gate for operators without beta entitlements. The Beta access panel now shows the signed-in role and explains missing permissions or load failures; the invite-code action stays visible and is disabled until an operator session and audit reason are present.
- Added a protected `/admin` Attribution view backed by deduplicated Polymarket Perps builder receipts, with fill-side notional, trader counts, receipt fees by asset, collector health, and a sequence-matched settled-earnings reconciliation. Added a separate read-only WebSocket/REST collector with overlap recovery and privacy-preserving trader fingerprints; it requires worker-host credentials and has not been enabled or live-validated.
- External withdrawal preflight with a separate Polygon gas estimate and bridge-route fee breakdown. Configured Polymarket Deposit Wallet withdrawals use a short-lived server authorization bound to the bridge address and amount; direct EOAs see their POL requirement before the Perps withdrawal begins.
- Polymarket Perps asset logos in the markets watchlist, mapped only from exact normalized ticker and asset-class pairs. Images lazy-load from Polymarket's own Perps entity assets, with ticker initials retained as the loading and error fallback.
- PerpsX Product Whitepaper for community, ecosystem partners and prospective investors, with sourced Perps mechanics, a precise product boundary, operating evidence gates, and explicit attribution, traction and security limitations. Available as Markdown, DOCX and PDF.
- Internal KOL campaign tracking in `/admin`: creator, campaign and per-post link IDs; custom short codes; first-touch Rewards attribution; campaign/platform breakdown; paginated search and CSV export. Clicks are daily aggregates without stored IP/device identifiers. Browser-reported fills are labeled unverified and are not suitable for payouts.
- Public status page at `/status`: live state of trading, wallet setup, the Polygon network and PerpsX accounts, 90-day uptime bars from checks every 5 minutes, pause switches shown automatically, and incidents with updates that the team publishes from the dashboard. `/api/status` and `/api/health` for external uptime monitors.
- PerpsX builder fee on Polymarket Perps, **off by default**. When switched on, trading sessions are attributed to the PerpsX builder and traders who approve the fee (one signature, revocable in Settings → Trading) pay it on filled orders; traders who do not approve pay nothing. Optional "required" mode for new positions only; closing is never blocked. The server keeps it off unless Polymarket reports the builder registered and enabled and the rate within its cap, and it can be paused instantly with an Edge Config switch. The Fees page states the fee when it is on.
- Rewards data protection: versioned database migrations, exact decimal points, an append-only points ledger enforced by database triggers, anonymous erasure records, and an integrity check (`npm run rewards:verify`).
- Polymarket wallet setup for new users: one sign-in, wallet created and funded gaslessly through an authenticated, allow-listed server signer.
- Polymarket account notifications in the header, with sounds for liquidation warnings.
- Scale (ladder) orders and TWAP orders with pause and resume.
- Size by risk in the order ticket: enter the amount to risk and a stop, get the size and the stop loss.
- Trade journal (History → Journal): closed trades with notes and tags, win rate, average win and loss, profit factor, and results by market and by tag; CSV export; notes sync across devices.
- Market screener: presets for biggest movers, highest and negative funding, and open interest, with volume and open-interest filters and annualized funding.
- Seven-day funding rate history per market in the terminal's Overview panel.
- Portfolio stress test: see PnL change and which positions would be liquidated if prices move by a chosen percentage.
- Shareable PnL cards for positions and closed trades, with an option to hide dollar amounts and the trader's referral link.
- Public market pages (`/markets/btc` and so on) with live stats, Open Graph images, a sitemap and robots.txt.
- Jurisdiction blocking: trading and funding pages are unavailable from countries in a configurable list, with a clear explanation page.
- 1m and 5m candles, and a chart tool that sets the order ticket's limit price from a click.
- Buy USDC with a card from the Wallet page (Privy funding; off until enabled).
- Team dashboard (`/admin`): live service health with latency, a markets monitor with anomaly flags and CSV export, users and growth charts, server event counters, pause switches and site notice controls with required reasons, an audit log, viewer and operator roles, deployment and compliance status, and quick links.
- Optional cookieless page-view analytics (off by default; the privacy text adapts).
- Browser tests of the main pages on desktop and phone, run in CI.
- Email templates (welcome, liquidation warning, price alert, weekly summary, product update) built with React Email, a server-side Resend sender with plain-text versions and one-click unsubscribe headers, and a local preview at `/emails-preview`.
- Email alerts: add and confirm an email in Settings → Alerts, choose price alerts, liquidation warnings and product news; price alerts are emailed from the server even when PerpsX is closed (cron), liquidation warnings at most once per market every 6 hours; signed one-click unsubscribe; product updates sent from the team dashboard with a test send first.
- Chart indicators (MA, EMA, Bollinger Bands, volume, RSI, MACD), drawing tools (horizontal lines, trendlines; select, drag, delete) and seven days of history.
- Order book depth chart and price grouping.
- Take-profit and stop-loss trigger lines on the chart.
- Price alerts and fill sounds.
- Trading sessions in Settings → Privacy: see every browser and device holding a Polymarket trading key for your wallet and sign out the others, so the wallet does not hit Polymarket's session limit. Keys from polymarket.com or other apps are left alone.
- PnL share cards redesigned and made exact: ROE is Polymarket's own figure, the mark comes from the same snapshot as the PnL, and cards show leverage, cross or isolated margin, entry and mark (or exit) price, size, the time in UTC and your referral link. Closed trades add the entry price from the fill, the price move, and a Liquidated tag. Hiding amounts also hides size.
- Redesigned share images: the PerpsX mark and Inter in bold, a lime-lit grid and glass frame; market cards show the live price, 24h change, a 7-day price chart and volume, open interest, funding and leverage; the site card shows live market cards with their own charts.
- Search and sharing: every public page has its own title, description and canonical URL; a 1200×630 share image; structured data for the organization, site, FAQ, docs articles and the markets list; a crawlable directory of all market pages; all docs in the sitemap; and account pages marked `noindex` instead of blocked. Search Console and Bing verification are set through environment variables.
- Download or delete your server data (Rewards, beta access and referrals, email alerts, synced preferences, activity and campaign attribution) from Settings → Privacy.
- Daily database backups to Cloudflare R2, locked against deletion for 90 days, with a monthly automatic restore drill (opt-in GitHub workflows), and a production environment checklist (`docs/PRODUCTION-ENV.md`).
- Realized PnL history and funding payments with per-market totals.
- Multichain bridge deposits and withdrawals.
- Optional cross-device sync of drawings, alerts and indicators.
- Optional Rewards program (points, tiers, quests, referrals).
- Operator pause switches for trading and wallet setup, with a site-wide notice; instant through Vercel Edge Config, or through environment variables.
- Shared rate limiting through Upstash Redis for the funding signer and sync.
- Security headers on every response (HSTS, frame denial, content-type and referrer policies).
- In-app documentation.

### Fixed

- The error screen now fully reloads the app when a JavaScript chunk fails to load, allowing the browser to fetch current assets after a transient timeout.
- Sponsored pUSD transfers to bridge addresses are now authorized only through a short-lived grant bound to the account, generated destination and exact amount; arbitrary pUSD transfer sponsorship is rejected.
- Closing a position no longer records an order submission as a confirmed position closure; the API records order submissions and fills separately.
- Wallet connection now starts from the landing page's single primary action, proceeds into the Polymarket trading session, and offers a retry instead of leaving users on an endless session spinner when wallet setup fails.
- Required PerpsX builder-fee mode now fails closed for new exposure when trader approval is missing or could not be verified, and no longer opens an untagged session after a builder-specific error. Reduce-only/close orders remain available; optional-fee mode remains non-blocking.
- The Builder status API now reports whether credentials are configured, instead of implying that Perps trades are attributed. Unknown Perps order statuses remain visible instead of being mislabeled as canceled. The trade ticket explains that entry TP/SL triggers use mark price and do not arm until the entry is fully filled; partial fills may remain unprotected.
- On phones, the storage notice no longer covers the terminal's Long/Short buttons.
- Screen-reader and voice-control names now include the visible text of the logo, the price chips and the search buttons (WCAG 2.5.3); axe reports no WCAG A/AA issues on the main pages.
- A Polymarket wallet that PerpsX creates for a new user can now make its first deposit. The one-time approval step sends 17 approvals at once, and the funding signer refused any batch over 8.
- On the terminal, pressing Enter on a focused button or link (Cancel, Close, a tab, Search) no longer submits the order ticket; it activates that control. The Enter shortcut still submits when no control is focused.
- Dialogs, market search, the wallet setup prompt and the mobile docs menu now keep keyboard focus inside while open and return it to where it was when they close. Dialogs that opened already showing (keyboard shortcuts, team dashboard) previously did neither.
- The open mobile menu is fully opaque, so the page headline no longer shows through the links; Escape now closes it on the landing pages too.
- Shared cards understated ROE for isolated positions, because they divided by the position's margin including its unrealized PnL.
- Opening PerpsX in several tabs at once no longer creates a trading key per tab: tabs wait for one another and reuse the same key, the way polymarket.com does.
- Error reporting in the browser could start without the user's consent and without scrubbing wallet addresses, because a second Sentry setup file was injected at build time. Only the consented, scrubbed setup runs now.
- A referral code is cleared after joining Rewards, so a second wallet on the same browser is not credited to the old referrer.
- On a new browser or after clearing data, people who already trade on Polymarket Perps with their wallet's own address now go straight to that account, with no wallet setup prompt or extra signature, the same as before Polymarket wallet setup was added.
- People who already traded on PerpsX as their wallet's own address were offered a new Polymarket wallet when the browser had no remembered account (new browser, localhost, or after clearing data). Saved credentials now reopen that account, and the setup screen offers "I already trade on PerpsX with this wallet".
- Public market pages returned 404 when Polymarket's API was briefly unavailable.
- Signed-in sync and Rewards failed under a local production build.
- Trading session keys piled up at Polymarket until the wallet hit `proxy_limit_reached`: sign-out never revoked keys, renewals left the old key active, and simultaneous opens created extra keys.
- The Overview panel's 24h high and low used the chart's full history instead of the last 24 hours.
- Minimum order sizes showed floating-point noise (0.00013000000000000002).

### Changed

- Redeployed the isolated Production backup service. Confirmed Vercel daily backup and restore-drill schedules are enabled; manually ran a fresh R2 backup with checksum verification and a successful isolated restore drill. The backup source currently contains user/Rewards rows and does not match the empty Neon branch supplied for the app, so the PerpsX beta release remains held until the production database source is aligned.

- Removed the build-time Google Fonts fetch; sans and monospace typography now use system font stacks so builds work when Google Fonts DNS is unavailable.
- Position closing now has a selected close size, visible quantity and approximate mark notional, clear market/limit behavior, and a final submit action. “Close all” lists the positions and shows sequential order progress and partial-failure guidance.
- The landing navigation and hero now share one state-aware primary action: “Connect wallet” before login and “Open terminal” after the session is ready.
- Refined the PerpsX landing hero around the live terminal preview, with factual multi-asset messaging, restrained category and metric cards, and responsive desktop/mobile composition.
- Reworked the landing hero into a side-by-side desktop layout and a centered mobile layout, with a subtle lime glow and fading grid behind its live terminal preview.
- Simplified the public navigation to one primary “Launch app” action; wallet connection remains in the trading terminal.
- Final editorial and accuracy pass on the PerpsX whitepaper: verified product claims against implementation and current Polymarket Perps docs, replaced generic phrasing with direct founder voice, clarified Rewards and analytics limits, and linked the direct trading workflow guide. Refreshed Markdown, DOCX and PDF copies.
- Cleaned the PerpsX whitepaper for external sharing: removed internal deployment-access status, replaced beta checklist language with focused development priorities, and removed numbered in-text citation markers while retaining named source links and material product disclosures. Refreshed Markdown, DOCX and PDF copies.
- Rewrote the PerpsX whitepaper as a founder-led product paper with a clear trading and account-flow diagram, concrete tool behavior and limits, venue boundaries, and evidence gates. Kept five official Polymarket references and the material beta, credential, Rewards and analytics disclosures. Refreshed Markdown, DOCX and PDF editions.
- Refined the PerpsX whitepaper source list to five official Polymarket references tied to specific claims, and removed unnecessary volatile venue-rate detail. Refreshed the Markdown, DOCX and PDF editions.
- Edited and formatted the public PerpsX product whitepaper for VC and community circulation, with consistent public-edition metadata, section hierarchy, terminology and evidence language. Retained material product, security and launch disclosures.
- Rebuilt the PerpsX whitepaper as a founder-led product paper with architecture and trust boundaries, actual workflow, venue mechanics, credential and data risks, Rewards limitations, commercial status, beta evidence gates, roadmap and glossary. Added explicit evidence standards for market sizing and scale claims. Refreshed Markdown, DOCX and PDF.
- Expanded the PerpsX product whitepaper into a complete, sourced product and risk document covering the real workflow, venue mechanics, session credential and data risks, Rewards limits, business-model status, roadmap and launch evidence gaps. Available as Markdown, DOCX and PDF.
- Refined the PerpsX whitepaper into a public-facing product paper focused on the trader workflow, Polymarket venue boundary, sourced Perps mechanics, launch stage and material risks; removed internal attribution, Rewards, KOL and admin implementation detail. Refreshed Markdown, DOCX and PDF copies.
- Clearing PerpsX data now asks for confirmation and says exactly what is removed and what is not (funds and positions on Polymarket are never affected).
- Wallet, Portfolio and History explain what connecting a wallet shows, with a link to explore markets first.
- The order ticket field is now "Position value (pUSD)", since it sets the size of the position, not the margin.
- Redesigned landing page, terminal, portfolio and mobile layouts.
- Accessibility: WCAG 2.1 AA contrast and ARIA fixes across all routes.
- Next.js 15.5.26 and patched dependencies.

### Removed

- Legacy builder-signing and relayer-authorization endpoints, replaced by the authenticated funding signer.

### Security

- Patched Next.js to 15.5.28, Sentry to 10.75.2 and Fastify to 5.12.6. The current dependency audit still finds one high-severity `ws` advisory and moderate advisories in the existing Privy/WalletConnect dependency tree; resolving those requires a separately tested wallet SDK upgrade.
- Funding signer restricted to the signed-in wallet and an explicit operation allow-list, with rate limits.
- Gas-sponsored approvals are limited to pUSD and Polymarket's position tokens, approved only to Polymarket's own exchange, adapter and Perps deposit contracts. Any token could previously be approved to any spender.
- CI now runs lint, all tests and a production dependency audit.

## Initial release

- Polymarket Perps trading interface: markets, order entry with TP/SL, positions, portfolio, wallet and history.
- Wallet login with Privy and Perps session management.
- Local CLOB API for development.
- 2026-10-26: Fixed the mobile session indicator getting stuck at “Checking session…” after the wallet signer client timed out. The header now exposes a wallet retry action. Focused tests (19), web typecheck, and diff check passed; live wallet-browser recovery remains to be verified.
- 2026-10-26: Fixed the trading approval prompt appearing before saved-session restoration completes. Refresh now waits for Privy wallet readiness and resumes valid encrypted Perps credentials without a new signature; near-expiry and venue-rejected credentials are cleared safely. Added focused refresh, expiry, 401, and account-switch regression tests.
- 2026-10-18: Fixed KOL campaign reporting query parameter bindings and added a regression test. Full tests, typecheck, lint, production build, and read-only Polymarket market-data smoke check pass; merged to `master` as `326a3bd`. Vercel deployment is blocked by an overdue team balance; the public URL remains disabled and migration v8 has not run there.

## 2026-11-05 — Unreleased affiliate intelligence

- Added disabled-by-default partner/admin workspaces, verified first-touch referrals, separate acquisition observations, wallet ownership challenges, source-backed activity reporting, performance targets, an independent receipt worker and auditable commission/payout records. Financial history and payment records require trusted source evidence; production rollout remains gated on build, source coverage and operational acceptance. No production deployment or migration was performed.

- Local verification: 587 tests passed across web/shared/backup, plus final focused accounting/API/restore checks; typecheck/lint/diff check passed. Optimized build remains blocked by workstation disk exhaustion, and live source/payment coverage and authenticated browser acceptance remain unverified.


## 2026-11-05 — Production-aligned affiliate release candidate

- Integrated the gated affiliate implementation onto the latest Production source, preserving current trading/funding/fee fixes and SDK versions. Both affiliate flags remain off; this release does not run affiliate migrations, start tracking workers or enable payouts. All 663 combined tests, repository typecheck and lint pass. Added guarded staging of a Production build before alias promotion.


## 2026-11-07 — Home v3 opt-in implementation
- Recreated the homepage handoff in the app with mobile layouts, live venue data, an illustrative leverage demo, terminal tour and accessible FAQ. The new homepage and fee claim flags default off; existing trading flows are unchanged.
- Missing financial observations show as unavailable; small market quotes retain venue precision instead of rounding to zero.


## 2026-11-07 — Home v3 background fidelity correction
- Restored the Claude handoff’s lime/teal colour fields, edge grid, hero dots, light beam and desktop atmosphere. Mobile retains the full static colour field while fixed decorative motion stays off.


## 2026-11-08 — Receipt collector recovery (unreleased)
- Added paced startup retries for rejected/temporarily unavailable builder authentication instead of exhausting host restarts, with shutdown cleanup and account verification preserved.
- Corrected stale green REST coverage and outdated zero-fee dashboard copy; added credential-renewal guidance for operators and viewers.

## 2026-12-01
- Removed remaining private-beta messaging from the Home v3 landing page and navigation. Landing CTAs now open the trading terminal, and the setup FAQ no longer describes beta access.
- Updated homepage and access-page metadata to remove stale private-beta language from search and social previews.

## 2026-12-01 — Admin wallet recovery
- Admin now gives Privy wallet enumeration eight seconds to become ready, then exposes the existing retry action instead of leaving the signer spinner running forever. Capped web test workers at two to keep database-backed suites stable; refreshed the lockfile's safe `cross-spawn` patch.
- Verification: typecheck, lint, shared tests (96), web tests (611), backup tests (6), production build (51 pages), and read-only mainnet smoke (94 instruments; BTC book 10 bids/10 asks) passed. Build retains the existing optional Farcaster module warning.

## 2026-12-01 — Faster public page startup
- The Home v3 navigation no longer prefetches every linked trading, market and docs route as soon as it enters the viewport. Account-only sync, liquidation and order-safety services load after sign-in, the market feed waits for the browser's first idle window, and the duplicate root market snapshot request is removed.
- Markets now renders the cached server snapshot immediately while the live feed catches up.
- Verification: full CI passed (typecheck, lint, 96 shared tests, 611 web tests, 6 backup tests, production build and 94-instrument read-only smoke). Mobile Lighthouse on the local production build scored Home 83 vs the live baseline 65; TBT 650ms vs 2.3s, Speed Index 2.1s vs 6.5s. Markets scored 54, with the cached list visible sooner; its measured LCP remains dominated by the late browser-storage notice. Local and live lab runs use different origins, so those scores are directional rather than a controlled before/after benchmark.

## 2026-12-01 — Restore established Perps close-only access
- Restored PerpsX’s prior close-only country and region classifications after the broader general-location list hid trading/position controls and rejected reduce-only orders. Polymarket’s live geoblock still gates new exposure; verified close-only users can again reduce positions. Focused geo tests (7/7), root typecheck, ESLint, and `git diff --check` pass. Deployed READY as `dpl_7gpUamtm6YdYpUnjEnU6Ay89MWJX`; the official domain, health, geo-status, and Markets endpoints returned 200.

## 2026-12-01 — Account and shared UI polish
- Refined the Home v3 venue label and text-selection treatment; standardized page-title hierarchy; added a shared section-heading component; rebuilt Profile overview and its account links; improved Settings framing and account identity card; and refined account-menu spacing, balance cards, and control targets. Typecheck, ESLint, and `git diff --check` pass. Vercel Production build completed and deployment `dpl_GDf5C6wvNqnWYiMRyb5bLMhyF1Xk` reached READY. Homepage, health, and Markets returned HTTP 200. Browser-level visual review could not run because local browser access was unavailable.

## 2026-12-01 — Consistent table and settings framing
- Raised the shared border contrast slightly, added restrained column guides to shared data tables and the order book/Trades panel, aligned dividers across desktop position columns, and separated Settings switches into clear rows.
- Verification: `git diff --check`, `npm run typecheck`, and `npm run lint` passed. No tests run. Browser screenshot review unavailable in this session.

## 2026-12-01 — Market, history and rewards polish
- Added consistent vertical alignment guides to market and fill-history columns, completed mobile divider framing for portfolio and rewards metric grids, and restored a visible page heading on the joined Rewards screen.
- Verification: root typecheck, ESLint, and `git diff --check` passed. No tests run.

## 2026-12-01 — Remove false page-level geoblocks
- Removed Vercel edge country redirects that could block eligible users from entire app pages or funding/recovery routes when edge geolocation disagreed with the location Polymarket sees. Order submission still requires Polymarket's live geoblock check.
- Verification: root typecheck, ESLint, and `git diff --check` passed. No tests run.

## 2026-12-02 — Public beta trading entry
- Visitors can browse the trading terminal without a beta session, and legacy `/invite` sign-in links for a market forward directly to that market. Wallet connection remains on the order ticket; account pages keep their access checks and referral codes continue to be captured.
- Verification: Vercel's clean production build and type validation passed. Production smoke checks confirmed `/api/health` returns 200; trade-route redirect verification is recorded in the release work log. No tests run.
