# Changelog

## 2026-10-26 — Search indexing and crawl controls
- Updated the homepage title and description, made invite URLs with redeemable codes `noindex` with a code-free canonical, and kept gated account/Rewards pages out of search results.
- Let crawlers read page-level `noindex` rules while continuing to disallow APIs; rebuilt the sitemap from reachable public pages and removed invented modification dates.
- Fixed account erasure when a beta user owns multiple referral codes; each disabled code now receives a unique irreversible tombstone hash.

## 2026-10-26 — Admin analytics accuracy
- Aligned Activity charts and totals to complete UTC windows, clarified reported-versus-verified metrics and retained-history limits, used the same event source for Rewards volume, and gated builder-receipt totals on active attribution plus fresh, caught-up indexing.

## 2026-10-25 — Team dashboard render reliability
- Fixed the Activity overview crash caused by an invalid date/time formatter option combination; malformed or missing timestamps now render a safe status.
- Added dashboard and per-panel error boundaries so a client rendering exception is reported and contained instead of replacing the whole Team dashboard.
- Verified with web typecheck, lint, optimized production build, and `git diff --check`.

## 2026-10-25

- Deployed the three-invite private beta update to Production as `dpl_J2zcXxcY3xVrS7iVQ53JJQjCaHRS`. Active beta users receive three separate single-use invite links in Profile; operators can issue tracked KOL batches. Access remains invite-only. Production build, route smoke checks, and anonymous API protections passed; signed-in operator/profile checks remain pending.

- Deployed mobile session recovery to Production as `dpl_VQAPcT2hYw1jpTsy9rZdegyuHcAZ` from commit `7c53fbc`. Wallet providers are no longer rebuilt during pending signatures, timed-out session checks have a safe retry state, and optional builder-status lookups cannot block approval. Public route and access-gate smoke checks passed.

Notable changes to PerpsX. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Changed
- Fixed a false “Approval needed” state during page refresh: the navbar now waits for wallet access and saved-session checks, and shows retry state for verification failures. Regression tests and the optimized production build pass.

- Set the PerpsX Perps builder fee to zero and disabled new PerpsX builder attribution. Polymarket's own fees and network costs remain unchanged.
- Paused Rewards trading-volume points and trading-based referral credits during the private beta until fills can be independently matched to the wallet claiming them. The server fails closed, browser syncing is off by default, and existing Rewards records remain unchanged.
- Reuse an unexpired Polymarket trading session when users sign out and back in on the same browser. Renewal is no longer triggered by a background timer; users can renew from the session indicator, or approve a new session after expiry. Added an explicit per-browser revoke action in Settings → Privacy.
- Added the founder wallet to the Production team-dashboard operator allowlist, preserving the previously configured operator. Redeployed the change; `/admin` and health checks pass, while authenticated role verification still requires the wallet’s one-time sign-in.
- Redeployed the current PerpsX workspace to Vercel Production (`dpl_34d5snfCkxUMUKEBhaQh4nZ66AsP`). The build generated all 49 static pages and the official-domain health/admin/invite routes respond; access remains invite-only.
- Deployed the current PerpsX workspace to Production with the invite-only beta, admin access controls, builder attribution analytics, Rewards access/data handling, withdrawal safeguards, market icons, whitepaper page and landing/header updates. Production remains invite-only.
- Replaced the competing connect and launch actions with one consistent **Enter beta** route in the landing header, hero and closing section. It opens the invite flow, where wallet sign-in and invite-code redemption are handled together; market browsing remains the secondary action.

### Added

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
- 2026-10-18: Fixed KOL campaign reporting query parameter bindings and added a regression test. Full tests, typecheck, lint, production build, and read-only Polymarket market-data smoke check pass; merged to `master` as `326a3bd`. Vercel deployment is blocked by an overdue team balance; the public URL remains disabled and migration v8 has not run there.
