# Affiliate intelligence: implementation and release report

Status: release candidate, affiliate feature disabled by default. Full affiliate activation is not certified production-ready.
Date: 5 November 2026.

## Architecture and trust boundaries

This adds a separate acquisition and accounting system alongside the existing KOL management and non-financial Rewards program. Existing KOL creators/campaigns/links, beta platform identities, signed wallet sessions, PostgreSQL connection management and builder receipts are reused. Browser-reported Rewards fills and activity telemetry never enter the new financial pipeline.

The flow is:

1. `/r/<code>` resolves an existing active KOL link and sets the existing signed first-touch cookie. An optional partner code on the signed-out invite page uses this same route. It grants no beta entitlement. Click requests, anonymous browser visitors, code applications, registrations and verified referrals are separate observations.
2. Successful beta authentication records acquisition registration independently after the response. This is not referral credit. If this observation fails, subsequent sign-in or verified claim can reconstruct it from the account's original creation time and signed touch.
3. A separate browser HTTP request submits a referral claim after platform and wallet authentication. It uses server cookies for both identities, checks beta entitlement, and serializes claims with database locks and unique constraints. It rejects accounts created before the touch, previously observed wallet activity, known partner identities, expired/inactive campaigns and conflicting/duplicate claims. Signed-cookie expiry is 30 days. Existing beta users are not backfilled into new credit.
4. Affiliate wallet invitations require operator access. A five-minute, single-use, origin-bound signature challenge proves wallet ownership. A separate operator action activates the partner. Additional partner wallets verify independently. Additional referral wallets need fresh ownership proof under the same platform identity and create no additional referral credit.
5. The standalone affiliate worker polls the existing immutable-identity builder receipt store using an anti-join, rather than assuming sequence delivery order. It creates a durable inbox, processes one event in a transaction/savepoint, and updates source-linked activity and daily aggregates together. No trading/order/funding callback depends on this work.
6. Idempotent commission calculations create pending records. Revenue share applies an explicitly configured rate to actual builder fees, not assumed venue fee-sharing rates. Referral/volume milestones and volume-based campaign bonuses use explicit thresholds/windows. Rules and targets are immutable contracts; overlapping revenue shares are rejected.
7. Reward approval/payment recording rechecks projections, exact settled receipt totals, collector freshness, unprocessed data, exclusions and unresolved review signals. Transitions and payout records are append-only. Payment references and reward payout identities are unique. A reversal records history; it does not recover a chain transfer.

Money uses PostgreSQL NUMERIC and decimal strings across APIs/exports, including values below one cent. The shared legacy driver parses NUMERIC to Number; every affiliate monetary read explicitly casts it to TEXT. Approximate chart scaling is presentation-only.

## What the interfaces provide

- Affiliate workspace at `/affiliates`, with overview, links/codes, private referral IDs, individual lifetime summaries, retained source history, deposits/withdrawals, executed volume, market/hour statistics, daily calendar, cohort retention, repeat/returning activity, targets, financial-input ROI, linear forecasts, rewards, exports and wallet proofs.
- Admin → Affiliates, with partner comparisons over the same range, onboarding/activation, wallet invitations, campaign-linked targets and agreements, reward transitions, evidence-based review decisions, referral exclusion/correction, failed event retries, source health and audit records. Existing Admin → KOLs remains the source for creator/campaign/link management.
- Affiliate requests always derive partner scope from the signed wallet. Caller-supplied partner IDs are ignored on the affiliate endpoint. Only administrators can select another partner. Individual referral responses omit raw platform identity and wallet addresses.
- CSV exports preserve decimals and neutralize spreadsheet formula prefixes. Referral exports are explicitly the current 50-row page. Individual source history is explicitly capped at the latest 200 records. Daily/weekly/monthly reports have a maximum 366-day custom interval; attribution and source records persist across reporting windows.
- Registration observations are separate from eligible referrals. Anonymous browser counts are not unique people. Repeats, bots, shared browsers and cookie deletion affect acquisition observations. Review signals are not fraud verdicts.
- Targets use their own contractual windows. Historical progress is computed using the report's end date, capped at the present. Deposit target achievement is unavailable unless a trusted financial source covers the target window. Forecasts assume the observed rate continues, have high uncertainty and are not calibrated prediction intervals.
- Received financial records remain inspectable during collector outages. Top-level receipt metrics are unavailable when source/worker/reconciliation coverage is stale, incomplete or pending.

## Database and migrations

The affiliate schema is deliberately **not** part of request-time Rewards migrations. Deploying this code with flags off does not create affiliate tables. The migration is additive; it reuses existing KOL, beta and receipt tables without rewriting accounts, orders, balances or positions.

Entities include partners, verified partner wallets, signature challenges, registrations, referral relationships and owned wallets, immutable evidence, anonymous visits/code observations, durable tracking events, processing checkpoints/health, source activity/daily projections, targets, commission rules, reviews/decisions, rewards, transitions, payout records and audit records. Indexes support scoped time ranges, receipt fingerprints, retry queues and current review state.

Do not run a migration against an unidentified environment. Verify the database target, restorable backup and role permissions first. Existing application migrations through version 14 must be reviewed/applied before the explicit affiliate migration. The migration uses a transaction and advisory lock; new receipt indexes can briefly lock the tracking table during creation. Schedule and measure this on a database clone before production.

```sh
# AFFILIATE_DATABASE_URL is supplied through the operator's secret manager.
npm run affiliates -- migrate
npm run affiliates -- once
npm run affiliates -- worker
```

`once` returns a failure exit code if processing/projection or settlement readiness fails. The worker logs structured tick/failure events and persists status. Failed projections retry with exponential delay, dead-letter after eight attempts, and require an audited operator retry. Events awaiting a referral remain durable and retry hourly without consuming the failure budget. Late referral/wallet verification releases matching pending events. Expired signature challenges are removed after an additional day; financial/evidence records are retained for lifetime audit. A final privacy/retention review is required before enabling this data collection.

No automatic destructive down migration is provided. Rollback disables flags and stops the worker; retain evidence and ledger tables for reconciliation. Backups and disaster recovery must include the new tables. Logical backups discover all public tables and now record the separate affiliate schema version. Restore creates that explicit schema before loading its tables, preserves exact SQL JSON values and rejects nonempty affiliate targets. An automated affiliate round-trip test covers this integration; verify the deployed backup service and a real remote restore before rollout.

## Configuration and safe rollout

Both flags default false:

- `AFFILIATES_ENABLED`: server routes/page and acquisition hooks.
- `NEXT_PUBLIC_AFFILIATES_ENABLED`: client navigation, code entry and independent claim retry; requires a client rebuild.

Web `DATABASE_URL`, collector `BUILDER_ANALYTICS_DATABASE_URL` and worker `AFFILIATE_DATABASE_URL` must identify the same reviewed database. Supply separate least-privilege roles. The worker needs read access to receipts and write access to affiliate ingestion/projection/accounting state, not access to trading credentials. Schema DDL belongs to a separate migration role. The web and collector must share the same stable `PERPS_BUILDER_TRADER_HASH_SECRET` to reconcile verified wallet identity; rotating it without an explicit identity migration breaks historical joins. Never put this secret or any builder proxy credentials in a public environment variable.

Reused security dependencies must be configured: signed-session secrets, the existing operator/viewer wallet allowlists, beta authentication, RPC support for contract-wallet signature verification, and shared rate limiting for multi-instance deployments. Existing browser telemetry and the old KOL dashboard retain their existing reported/unreconciled meaning.

Release sequence:

1. Review the diff on the intended release baseline and resolve the independent blockers below. Do not deploy the mixed checkout as an implicit release.
2. On a disposable PostgreSQL/Neon clone, apply the explicit migration twice, verify existing accounts/trading schema remain unchanged, run the worker/backfill and inspect exact source reconciliations. Validate restrictions with application/worker roles, not the migration owner.
3. Configure the existing authenticated builder collector, confirm the account ownership check, stable HMAC key, backfill coverage and matching settled snapshots. Existing collector deep replay covers a rolling 90 days; this does **not** prove earlier lifetime history is complete. Affiliate ingestion imports all receipts that are actually retained, without inventing missing history.
4. Connect finalized financial records using an authenticated server adapter or the explicit trusted export importer. Confirm the export's account ownership, asset units, stable source identities, finality and completeness before acknowledging it.
5. Run all automated checks and obtain a successful optimized build, then verify desktop/mobile partner/admin flows with dedicated entitled wallets. Verify existing trading/session/funding behavior separately. No live order or funds action was performed by this task.
6. Review privacy disclosures and retention, full backup/restore, monitoring, load and query plans. Deploy an exact reviewed candidate with flags off. Enable first for selected test partners, observe the pipeline, then enable broadly only with operator authorization.
7. To roll back: disable both flags/rebuild the client, stop the affiliate worker, preserve all tables and investigate/reconcile retained events. Existing trading continues. Stop or change the separate builder collector only under its existing runbook.

## Financial export boundary

A builder receipt proves an attributed executed fill and its fees. It does not prove a deposit, withdrawal, every order placed, or all untagged venue activity. This repository does not establish a server-wide authenticated financial history capability. Browser funding attempts, submitted transaction intents and local funding-operation status are not treated as finalized deposits/withdrawals.

The available adapter seam is `ingestEvent`, callable only from trusted server/worker code. There is no browser endpoint for authoritative fill or financial ingestion. For reviewed finalized exports:

```sh
npm run affiliates -- import-finance /absolute/path/finalized-export.json --confirm-authoritative
```

An export is an object with `source: "finance:<source-name>"`, ISO `coverageStart`/`coverageEnd` and an `events` array. Each event has `source: "<source-name>"`, stable `sourceId`, the HMAC `fingerprint`, `kind: "deposit" | "withdrawal"`, asset, exact decimal-string amount, ISO occurredAt and nonempty source evidence. Optional fee/builderFee/orderId/market/buy use the server event schema. Only finalized records belong here; monetary units must already match the named asset. Limits are 10 MB and 5,000 records per export. The source ID/payload must remain identical across repeated exports. Conflicting payloads fail the transaction rather than overwriting history. The imported file's SHA-256 and record count are audited without logging credentials or file contents.

The importer does not authenticate a vendor export by itself. The privileged operator attests the source boundary with `--confirm-authoritative`. Its coverage metadata describes that export, not proof of wider lifetime completeness. Importing a fixture in a test does not establish live financial integration.

Payout records are likewise **operator-attested external payment records**, not independent proof that money moved, and this application sends no payments. A production external-payment receipt adapter and asset-specific rounding/dust/batch-payment policy must be verified before automating payouts. Paid records must not be represented as independently chain-verified by this implementation.

## Verification and outstanding release gates

Automated tests cover real EOA signature/wrong-signer verification, challenge replay, new/existing/duplicate identities, prior wallet activity, duplicate codes, partner wallets, multiple owned referral wallets, campaign expiry, authorization/CSRF/rate limits, immutable evidence, partial fills, non-fill volume exclusion, decimal precision, duplicate/out-of-order receipt ingestion, historical replay, database failure/savepoint recovery, worker restarts, bounded dead-letter recovery, deposits/withdrawals through the trusted seam, attribution-date boundaries, exact settlement mismatch detection, overlapping agreement rejection, milestone idempotency, payment transition/reference deduplication, scoped reports and administrative corrections. An offline load case projects/replays 1,000 fills; it is not a production capacity certification.

Local verification: 485 web tests, 96 shared tests and 6 backup-service tests passed (587 total). Repository typecheck, lint and `git diff --check` passed. After the final reward-eligibility refinement, 40 focused affiliate/API/backup tests passed, including an exact affiliate backup/restore round trip. The CLI also refused to run without an explicitly configured affiliate database, as intended. The optimized build encountered `ENOSPC` on this workstation and was terminated; only its isolated generated output was removed. No build success, signed-in browser screenshots, production migration, deployment, live venue receipt collection, financial import or funds transfer is claimed.

The requested end-to-end production acceptance remains blocked on:

- A successful production build with adequate disk/memory and desktop/mobile authenticated acceptance.
- Reviewed production database, migration-role scope and a restorable backup containing affiliate tables.
- Live authenticated receipt ingestion, builder tagging/settlement reconciliation, shared identity HMAC and proven historical coverage.
- Authoritative finalized deposits/withdrawals and complete order-history access; current application telemetry cannot replace these sources.
- Independently verified external payment receipts, asset precision/rounding and batch settlement policy before automated payouts.
- Privacy/retention review, realistic production load tests, alert delivery, monitoring ownership and recovery drills.

Known identity limits: signed wallets and platform account IDs prevent repeated credit for known identities, but cannot prove two independently created platform accounts/wallets belong to different humans. Such Sybil/manipulation cases require additional authoritative identity evidence and administrative review; the system does not label them proven fraud automatically.


## Production-aligned release candidate — 5 November 2026

Prepared in an isolated branch on current Production/master `e566d9e`, preserving newer trading, funding, fee-display and SDK 0.15.0 changes. Validation on this combined candidate passed 561 web tests, 96 shared tests and 6 backup-service tests (663 total), repository typecheck and lint. The only merge conflict was resolved by preserving the current operational runbook and appending the affiliate release guidance.

Production configuration currently has neither affiliate flag; both remain false. This release stages dormant code with the guarded `--skip-domain` option before promotion. It applies no affiliate migration, starts no affiliate worker and activates no financial reward/payment processing. The existing service remains independent of these unfinished live-source acceptance gates. Deployment/build/promotion results are recorded in the task handoff; they are not implied by the local verification above.
