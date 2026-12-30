# Operations runbook

Procedures for running PerpsX in production. Keep this document short and current; update it after every incident.

## Pause switches

Two ways to flip them. Either one pausing is enough.

1. **Instant (preferred): Vercel Edge Config.** Vercel → Storage → `perpsx-ops` → Items. Set `opsPauseTrading`, `opsPauseWalletSetup` (true/false) or `opsNotice` (text). The server sees the change within about 10 seconds; no deploy.
2. **Fallback: environment variables.** Vercel → Project → Settings → Environment Variables, change the value for Production, then **Redeploy** (about one minute).

The dashboard (`/admin` → Controls) can also flip them, but only with `VERCEL_API_TOKEN` on the server. That token has full access to the Vercel team, so it is deliberately **not** set in production: switch in Vercel instead, and write the reason in the incident log. `EDGE_CONFIG` (a read-only token for `perpsx-ops`) is set.

Open tabs pick up a change within a minute.

| Switch (Edge Config item / env variable) | Effect |
|---|---|
| `opsPauseTrading` / `OPS_PAUSE_TRADING=true` | Blocks new and position-increasing orders, including scale orders and TWAP slices. Closing positions, reduce-only orders and cancellations keep working. |
| `opsPauseWalletSetup` / `OPS_PAUSE_WALLET_SETUP=true` | `/api/funding/sign` returns 503: no new Polymarket wallets and no gasless funding. New users wait instead of falling back to their bare wallet. |
| `opsPauseBuilderFee` / `OPS_PAUSE_BUILDER_FEE=true` | Turns the PerpsX builder fee off: new trading sessions are not attributed, so new orders pay no PerpsX fee. Applies to sessions opened after the change (a page load); a tab already open keeps its session until reloaded. Traders' approvals are kept and apply again when the pause is lifted. |
| `opsNotice` / `OPS_NOTICE="…"` | Shows a banner on every page (max 280 characters). |

Check the live state at `/api/ops/status`. To resume, set the items to `false` (and any env switch to `false`, then redeploy).

Polymarket stays reachable directly at polymarket.com, so a pause never traps a user's funds.

## Geographic restrictions

- The middleware and order client mirror Polymarket Perps' published geographic policy. Fully blocked jurisdictions cannot use trading/funding pages. Close-only jurisdictions can retain the trade interface to reduce exposure, but funding is blocked and each order is checked against Polymarket's live `https://polymarket.com/api/geoblock` endpoint. Cancellations remain available.
- The in-code country/region snapshot must be reviewed against [Polymarket's geographic restrictions](https://docs.polymarket.com/api-reference/geoblock) before every Production release; operator environment variables may add restrictions but must not override Polymarket's rules. An unknown location or failed live check blocks order submission.
- Do not advise users to use a VPN to bypass restrictions. Report false positives to Polymarket support and keep trading paused for the affected jurisdiction until its status is clear.

## Status page and uptime monitoring

- **Public page:** `/status` (linked in the footer). Shows trading (Polymarket Perps), wallet setup (relayer), the Polygon network and the PerpsX database, each with 90-day uptime bars, plus open and recent incidents. Pause switches appear there automatically (for example "Trading: Paused by PerpsX").
- **History:** Vercel Cron calls `/api/cron/status` hourly (`CRON_SECRET`) and stores daily counts per component (`status_daily`, kept 120 days) and the latest result (`status_latest`). Until it runs, the page shows a live check and "No history yet". Like the other crons, it cannot reach the app while Vercel Password Protection is on.
- **Incidents:** `/admin` → Status page. Operators publish an incident (title, impact, affected components, first update), post updates, and resolve it; everything is public and written to the audit log. Post one whenever users are affected, and for planned maintenance (impact "maintenance").
- **JSON:** `/api/status` (public summary) and `/api/health` (200 whenever the app is serving; no dependency checks).

**External monitor (independent of Vercel).** The status page runs on the same Vercel account as the app, so a Vercel-wide problem (such as the billing suspension of October 2026) takes both down. Keep an outside monitor:

1. Create a free account at UptimeRobot (or Better Stack) with the team email.
2. Add an HTTP(S) monitor for `https://www.perpsxdex.xyz/api/health`, every 5 minutes, alerting by email and Telegram.
3. Add a keyword monitor for `https://www.perpsxdex.xyz/api/status` that alerts when the response does **not** contain `"overall":"operational"`.
4. Optionally publish the provider's hosted status page and set `NEXT_PUBLIC_STATUS_MONITOR_URL` to its URL; `/status` links to it.

Monitors cannot reach the site while Vercel Password Protection is on; add them at launch, or use a Protection Bypass for Automation token.

## Incidents

**Severity.** *SEV1*: funds at risk, credentials exposed, or wrong orders being sent. *SEV2*: trading or funding unavailable for many users. *SEV3*: degraded feature, workaround exists.

For any SEV1 or SEV2:

1. Name one incident lead. They decide; everyone else investigates.
2. Contain first: use the pause switches above, or roll back (below).
3. Post a short `OPS_NOTICE` so users know what is happening.
4. Keep a timeline as you go (times, actions, findings).
5. When resolved, write a blameless postmortem within three working days: impact, root cause, what went well, and follow-up actions with owners.

### Playbooks

**Wrong or unexpected orders being sent.** Set `OPS_PAUSE_TRADING=true` immediately, then roll back to the last good deployment. Identify affected accounts from Sentry and user reports; do not attempt to trade on users' behalf.

**Builder credentials exposed** (committed, logged, or sent to a client). Set `OPS_PAUSE_WALLET_SETUP=true`. Revoke and recreate the keys at polymarket.com/settings?tab=builder, update `POLY_BUILDER_*` in Vercel, redeploy, then lift the pause. Review relayer activity for the old key.

**Session secret exposed.** Generate a new `REWARDS_JWT_SECRET` (and `FUNDING_SESSION_SECRET` if set) with `openssl rand -base64 48` and redeploy. All sign-in cookies become invalid; users sign in again. No funds are affected.

**Polymarket API or relayer outage.** Confirm on Polymarket's status channels and the dedicated engineering group. Post an `OPS_NOTICE`; pause wallet setup if relayer calls are failing. Do not retry aggressively: the app already backs off on rate limits.

**Database outage** (Rewards, sync). Trading and funding are unaffected. Post a notice if needed; restore from Neon point-in-time recovery if data was lost.

## Releases

**Production Git deployments are disabled.** `apps/web/vercel.json` disables automatic deployments from `master` and `main`, so a push or merge does not publish a release. After a reviewed merge, use `npm run preflight:production` and `npm run deploy:production` from a clean, pushed release branch based on current `origin/master`, with explicit owner authorization. The deploy script explicitly targets the existing Vercel project `perpsx`, so a clean unlinked worktree cannot create a different project. Do not deploy a dirty checkout or use raw `vercel deploy --prod`.

**Workspace alignment.** `localhost` serves the checkout and working-tree contents used by its development server; it is not a synonym for Production. Before comparing or releasing, inspect `git status --short --branch`, `git rev-parse HEAD`, and `git rev-parse origin/master`. If the checkout is behind Production, preserve its dirty and untracked work in a named stash or patch, create a branch from current `origin/master`, and integrate selected changes there. Never copy an entire stale checkout over a newer Production tree or deploy an unreviewed dirty worktree.

Use `npm run deploy:production` for an intentional CLI release. Its preflight requires a clean named branch with an up-to-date pushed origin upstream, refreshes `origin/master`, requires the release to contain the latest `master` tip, and confirms that a READY Production deployment's recorded Git commit is included in that release. Otherwise it stops before uploading anything. Run `npm run preflight:production` to check without deploying. Do not use raw `vercel deploy --prod` for application releases because it bypasses these freshness and rollback guards. A deployment with no recorded Git commit or a release checkout that does not contain Production history must be reconciled through Git before the next deploy.

1. Every change lands through a pull request with passing CI (lint, typecheck, tests, build, audit) and one approving review.
2. Check the Vercel preview deployment of the pull request: landing, markets, `/trade/6`, wallet and settings, on desktop and a phone.
3. Merge to `master`; because Git deployments are disabled, merge alone does not deploy. Run the guarded Production deploy only after owner authorization and preflight success.
4. Verify the READY deployment revision and aliases; smoke production: pages load, live prices stream, `/api/ops/status` responds, and `npm run smoke:mainnet` passes.
5. Watch Sentry for 30 minutes after release.

**Rollback.** Vercel → Deployments → previous production deployment → **Promote to Production**. This is instant; follow up with a revert commit so `master` matches production.

## Access and secrets

- Secrets live only in Vercel environment variables and the team password manager. Never in chat, email or the repository.
- Hardware-key two-factor authentication on GitHub, Vercel, Neon, Privy, the domain registrar, email and the Polymarket builder account.
- At least two administrators on every service; accounts belong to the company, not individuals.
- When someone leaves: remove their access the same day and rotate any secret they could read.
- Rotate builder credentials and session secrets at least every six months, and immediately after any suspected exposure.

## Builder receipt analytics

`/admin` → **Attribution** reads the private Polymarket Perps builder receipt ledger. It is separate from browser-reported activity in Overview. It reports only fills attributed to the registered builder; it is not a count of all PerpsX orders or total Polymarket volume. The receipt-fee card is a sum of `builder_fee` rows, not a settled account balance. Use Polymarket's authenticated settled earnings summary before reporting realized revenue.

**Data path.** The standalone `scripts/perps-builder-earnings-worker.ts` process authenticates with the builder account's Perps proxy and secret, subscribes to `builderFills`, and backfills REST receipts on startup, reconnect and on a timer. It deduplicates on `earning_id`; a daily 90-day reconciliation also fetches Polymarket's settled earnings summary at the same `as_of_sequence` and compares fills and fees by asset. It refuses to start if `/v1/account/credentials` does not return the configured `PERPS_BUILDER_ADDRESS`. Trader wallets are HMAC-fingerprinted and only the fingerprint is persisted. The hash key must remain stable; changing it makes old and new unique-trader counts incomparable. When Rewards receipt sync is enabled, the web service uses a separate read-only credential and the same HMAC key to match a user's signed-in Rewards wallet to receipt fingerprints; browser-reported fills are not accepted.

**First setup.**

1. Apply the app's versioned schema migrations with the app migration credential: `DATABASE_URL='<app database URL>' npm run rewards:migrate`. Migration 16 adds a stable UUID to each existing KOL attribution without deleting or rewriting attribution history. Verify its version before starting the updated worker.
2. Apply `scripts/builder-analytics-kol-migration.sql` once to the dedicated builder analytics database using its schema-owner role. This additive migration creates the cross-database mapping table and worker mapping-health columns; never run it against the app database.
3. Create separate least-privilege credentials. The worker's `KOL_ATTRIBUTION_READONLY_DATABASE_URL` must have `CONNECT`, schema `USAGE`, and column-level `SELECT (attribution_id, creator_id, campaign_id, link_id, address, attributed_at)` on app `kol_attributions`. The worker analytics credential (`BUILDER_ANALYTICS_DATABASE_URL`) needs `SELECT, INSERT` on receipts; `SELECT, UPDATE` on ingestion state; `SELECT` on receipt rows and mapping rows; and `INSERT, UPDATE` on mapping rows. The operator web app separately uses `BUILDER_ANALYTICS_READONLY_DATABASE_URL` with `SELECT` only on analytics tables. Do not give the worker a full app-database URL. The worker HMACs addresses in memory and persists no wallet address in the analytics database. Keep `PERPS_BUILDER_TRADER_HASH_SECRET` stable; rotation splits identity matching across fingerprints and requires explicit historical remapping to restore continuity.
3. In `/admin` → **Attribution**, use **Create worker credentials** while connected to the owner signer for the configured builder Perps account (`0xa36adFc1075cf8B22093135ee93b57F6e4d24b61`). This is the address shown under Polymarket Settings → Builders → Perps, not the profile's API-only account address (`0x2386…7ce6`) and not the 32-byte CLOB builder code. This explicitly authorizes an unlabelled Perps session; Polymarket support says unlabelled proxies do not consume the account's 10 labelled-proxy slots and a new unlabelled proxy replaces the previous one. Do not create repeatedly: replacing it invalidates the old worker credentials. This does not place an order, move funds, or enable builder fees. The UI verifies the selected account with a read-only portfolio request, displays only `proxy` and `secret` in page memory, and never stores them in browser storage. Copy them directly to the worker host secret manager and clear them from the page. Never expose or configure the session `privateKey`; the collector does not need it. These are not CLOB/relayer `POLY_BUILDER_*` credentials.
4. In a separate always-on Node 24 worker service, set `BUILDER_ANALYTICS_DATABASE_URL` to the restricted analytics write role, `KOL_ATTRIBUTION_READONLY_DATABASE_URL` to the restricted app-source role, `PERPS_BUILDER_ADDRESS` to the registered builder Perps account, `PERPS_BUILDER_PROXY` and `PERPS_BUILDER_SECRET` from the provisioning flow, and a random stable `PERPS_BUILDER_TRADER_HASH_SECRET` (at least 32 characters). Keep proxy credentials in the worker host secret manager. Set the same stable HMAC key as a server-only Vercel variable for Rewards fingerprint matching; never use a `NEXT_PUBLIC_*` variable. Perps sessions default to one-week expiry; renew before expiry, update the worker secret manager, then restart the worker.
5. Set the worker start command to `npm run builder-earnings:worker`, keep one replica (the database advisory lock also prevents a second collector), and enable automatic restart on failure. Do not expose an inbound public port.
6. Check `/admin` → Attribution: the stream should connect, REST reconciliation should complete, and the earnings-summary check should match by asset and sequence. Review worker logs for `builder_worker_started` and `builder_receipts_reconciled`; the logs omit credentials and trader addresses. The KOL panel records the first successful 90-day REST backfill boundary; its “all time” receipt figures cover indexed records from that timestamp, not earlier PerpsX activity.
7. Before making a public or investor claim, validate one eligible attributed receipt using a separately approved test trader. A real trade moves funds; use a small amount and wallet only with explicit operator authorization. Confirm the receipt once in the UI and reconcile receipt fees with Polymarket's settled earnings summary. Do not turn on builder fees as part of this analytics setup.

**Recovery.** If the worker is down, the dashboard marks the last REST sync stale. Restarting performs an overlapping backfill and a 90-day reconciliation; duplicate receipts are ignored by the primary key. For an authentication error, verify the builder account, proxy key and secret in the worker host, rotate credentials there if needed, then restart. Never paste credentials into chat or issue logs. If the 90-day reconciliation or summary comparison fails, treat the dashboard as incomplete and do not use it for revenue claims until reconciled.

## Product activity retention and access

- PerpsX browser telemetry is labeled `browser_reported`; a signed-in wallet match is identity context only, not proof of a Polymarket order or fill. Invite redemption/creation and operator access changes are recorded from server code as `app_server` events. Polymarket builder earnings remain a separate receipts ledger.
- A daily Vercel Cron at 03:17 UTC runs `/api/cron/activity-retention` using `CRON_SECRET`. It rolls activity older than 12 months into `activity_aggregate_daily` grouped by UTC day, source, event type, market and side, without an address field, then deletes the raw event rows in the same transaction. Concurrent runs are serialized and repeatable.
- Before releasing the additive schema migration, verify the Production database target and a restorable backup. After release, check the cron invocation and `activity_retention_state.last_run_at` / `last_deleted`; confirm expired identifiable rows are gone and aggregate rows contain no wallet identifiers. The endpoint returns 401 without the cron bearer secret.
- `/admin` aggregates are available to dashboard viewers. The user list and individual wallet profiles are operator-only; opening either is written to the append-only admin audit log. Do not use browser-reported counts as exchange-wide totals or public traction claims without clear source and coverage qualification.
- The owner approved an optional 0.03% PerpsX builder fee on 30 November 2026. Keep `PERPS_BUILDER_FEE_REQUIRED=false`; traders must explicitly approve the fee and can revoke it. A declined or revoked approval must not block trading, but those fills are not attributed and do not earn PerpsX Rewards points. Enable the server receipt sync only after the app migration, collector, read-only analytics DB URL, matching HMAC secret and receipt-to-wallet identity have been verified in Production. The fee and sync remain off until that release is deployed. Collector inactivity or stale reconciliation must fail closed for Rewards.

## Backups

Three layers protect the database (Rewards, email subscriptions, synced preferences, audit log):

1. **Neon point-in-time restore**, 7 days on the Launch plan. Neon → Branches → Restore. Restore into a new branch first, check it, then switch. The `main` branch is protected.
2. **Daily backup to Cloudflare R2**, run by the separate Vercel project `perpsx-backup` (`apps/backup`, cron 02:30 UTC → `/api/backup`). It exports every table with the read-only `backup_reader` role in one consistent snapshot, as chunks of Postgres's own JSON with a SHA-256 each, writes `manifest.json` last, then reads every object back and compares. Bucket `perpsx-db-backups`: private, lock rule makes everything under `daily/` undeletable for 90 days, lifecycle removes it after 120. Not encrypted by us (owner decision, 2026-10-12); R2 encrypts at rest and the token is limited to the bucket. Backups contain email addresses: treat the bucket and any downloaded file as personal data.
3. **Daily restore drill** (same project, 04:00 UTC → `/api/drill`): restores the newest backup into an empty in-memory Postgres, checks checksums, row counts and `rewards:verify`, and fails if the newest backup is over 30 hours old. Restore prerequisites include versioned definitions for separately provisioned tables such as `kol_builder_attribution_fingerprints`, which can appear in backups whose manifest predates that app migration. This is also the alarm for a backup that silently did not run.

Failures of either job email `ALERT_EMAIL` (via Resend). Vercel → `perpsx-backup` → Logs shows every run. Environment of that project: `DATABASE_URL` (backup_reader, direct host), `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `CRON_SECRET`, `RESEND_API_KEY`, `EMAIL_FROM`, `ALERT_EMAIL`. The project has no git deployments and its Vercel Root Directory is `apps/backup`; run `vercel deploy --prod --project perpsx-backup --yes` from the repository root. Deploying from `apps/backup` makes the CLI resolve the project root twice.

The GitHub workflows (`db-backup.yml`, `db-restore-drill.yml`) do the same with `pg_dump` but cannot run while the GitHub account has unpaid Actions billing.

**Restore (disaster):** create a new, empty Neon branch or database, then

```bash
DATABASE_URL='<empty target>' R2_ACCOUNT_ID=... R2_ACCESS_KEY_ID=... R2_SECRET_ACCESS_KEY=... R2_BUCKET=perpsx-db-backups npm run rewards:restore
```

It takes the newest complete backup (or a `daily/<time>/manifest.json` given as an argument), checks every checksum, refuses a target that already has accounts, loads the rows, runs any newer migrations, compares row counts and runs the integrity check. Then point `DATABASE_URL` at the new database. Delete any downloaded backup files after use.

After any restore, run the integrity check against the restored database before switching to it (see Rewards data below).

## Rewards data

The rewards ledger is the permanent record of every point awarded. It is protected in the database itself, not only in code:

- **Append-only.** Triggers refuse any update, delete or truncate of `rewards_ledger` and `rewards_fills`, and any delete of `rewards_accounts`. Fix a wrong award with a new `adjustment` row (negative or positive), never by editing.
- **Erasure is the only delete.** Leaving Rewards or "Delete my data" removes the account and its history through `lib/server/rewards/erasure.ts`, which writes an anonymous row to `rewards_erasures` (reason, points and row counts, no address). That table is append-only too.
- **Exact numbers.** Points are `numeric(20,2)`, so sums never pick up floating-point error.
- **Totals are derived.** Lifetime and season totals (and the leaderboard) are sums of the ledger and can always be rebuilt from it.

**Schema changes** go through versioned migrations in `lib/server/rewards/migrations.ts` (recorded in `schema_migrations`, one transaction each, behind an advisory lock). Never edit a shipped migration; add the next version. Apply before deploying code that needs it:

```bash
DATABASE_URL='<production url>' npm run rewards:migrate
```

**Integrity check:** proves every total matches the ledger and every point-earning fill has its ledger row. Read-only; exits 1 on any mismatch.

```bash
DATABASE_URL='<url>' npm run rewards:verify
```

Run it after every migration, after every restore, and monthly. If it fails: pause Rewards (`REWARDS_ENABLED=false`), do not hand-edit rows, restore the last good point into a Neon branch, compare, and fix with adjustment rows.

**Restore drill (monthly):** automatic, see Backups. Check that the month's run passed; if it failed, treat it as an incident.

**What is not in the database:** positions, balances, orders and trade history live on Polymarket and are never lost by a PerpsX outage. Browser-only data (journal notes without sync, chart drawings, alerts) lives on the user's device unless they turn on sync.

## Access mode: operator guide

Yeh gate sirf PerpsX app ka access control karta hai. Yeh Polymarket ko directly use karne se kisi ko nahi rok sakta, aur PerpsX funds custody nahi karta. Beta invite sirf app access deta hai—Rewards points, tokens, commission ya payout nahi. Existing Rewards program alag aur unchanged hai. Beta access ke liye waitlist ya email collection nahi hai.

### Testers invite karne se pehle

1. `DATABASE_URL` ko team ke Postgres database par set karo. `NEXT_PUBLIC_PRIVY_APP_ID` wahi Privy app hona chahiye jo site use karti hai.
2. Production ke liye `BETA_SESSION_KEY` mein kam se kam 32 random bytes ka server-only secret set karo aur use stable rakho. Legacy `BETA_SESSION_SECRET` fallback hai. Key badalne se active sessions invalidate aur stored referral codes unreadable ho sakte hain. Secret ko repo, browser variable, chat ya is document mein kabhi mat daalo.
3. Beta invite manager wallet ko `BETA_OPERATOR_ADDRESSES` mein rakho. Isse sirf Beta access controls par write permission milegi; baaki `/admin` read-only rahega. Existing team controls ke liye `ADMIN_ADDRESSES` aur `OPERATOR_ADDRESSES` alag hain. Privy sign-in se admin rights nahi milte; admin wallet se SIWE sign-in bhi chahiye.
4. Intended database par `apps/web` se `npm run rewards:migrate` chalao. `schema_migrations` mein current release ka latest version (is release mein 20) verify karo; allowed admin se sign in karke `/api/admin/beta` check karo. App database kholte waqt migration ensure bhi karta hai, lekin real launch se pehle migration explicitly apply aur verify karo.
5. Launch mode `INVITE_ONLY` rakho jab tak reviewed production release aur launch gates complete na hon. Naye database mein yahi default hai.

### Ek tester ko access dena

1. Operator wallet se `/admin` kholo aur **Beta access** tab chuno.
2. Audit reason (kam se kam 5 characters), code ki use limit, aur optional expiry bharo; phir code banao. Raw code sirf ek baar dikhega—`/invite?code=…` link turant copy karke tester ko private bhejo. Operator invite ka raw code database mein nahi rakha jata, sirf hash.
3. Tester link khole, Privy se wallet sign in kare, aur code redeem kare. Account key verified Privy identity hai; server usse random internal PerpsX ID se map karta hai. Wallet address beta user ID nahi hai.
4. **Beta access** refresh karke internal ID, admission source, status aur last seen check karo. Isse Rewards membership ya points nahi badalte.

Tester pehle sign in kar chuka hai par link kho gaya ho, toh woh `/invite` par dobara sign in kare. Uska internal ID list mein aa jayega; operator us ID par **Grant access** use kar sakta hai.

### Referrals (optional aur operator-controlled)

1. Sirf selected, already admitted users ko referral allowance do. **Beta access** mein total allowance set karo. Platform unke liye link banata hai, jo Profile mein remaining count ke saath dikhega.
2. Link unhe bhejo ya unhe share karne do. Har successful first redemption ek allowance consume karta hai. Redemption atomic hai; invalid, expired, disabled, exhausted, revoked aur self-referral reject hote hain.
3. Allowance badhane se total limit badalti hai, remaining count nahi. Points, token, fee share ya compensation promise mat karo—iss referral mein kuch bhi financial incentive nahi hai.

### Access safely rokna

- **Disable invite** karne se us code ka aage use band hoga. Jo log pehle redeem kar chuke hain unka access nahi katega.
- **User revoke** alag action hai; audit reason zaroor do. User nayi exposure ya deposit nahi kar payega. Recovery mein balance dekhna, open orders cancel karna, position reduce/close karna aur available funds withdraw karna allowed rahega. Relayer sirf reviewed, exact bridge withdrawal transfer sign karega; pehle safe read-only lookups bhi allowed hain.
- Recovery action fail ho toh uncertain transaction ko blindly retry mat bolo. Polymarket Open Orders, Positions, Activity aur transaction status pehle check karo. User Polymarket ko directly bhi use kar sakta hai.
- Galti se revoke ho toh operator explicit **Grant access** kare; entitlement history delete mat karo. Beta operator dusre admin controls nahi chala sakta.

### Launch mode

Public launch ke liye pehle reviewed PR merge karo, required preview/recovery/legal gates verify karo, phir runbook ka guarded Production deploy aur smoke checks complete karo. Uske baad authorized beta operator `/admin` → **Beta access** mein audit reason likh kar **Open public access** select kar sakta hai. API same-origin aur operator checks enforce karta hai, aur change append-only admin audit log mein record hota hai. Public mode naye eligible signed-in users ko access deta hai; explicitly revoked accounts revoked hi rehte hain. Polymarket geographic restrictions apply, as described above.

Mode badalne se pehle login, invite redemption, expired/disabled/exhausted codes, simultaneous redemption, self-referral rejection, operator authorization, recovery withdrawal, order cancellation, audit records aur database backup verify karo. Support coverage aur Sentry/status monitoring tayyar rakho. Funds move karne wale test ke liye production wallet use mat karo. Live funding/withdrawal test ke liye operator se specific wallet aur amount pehle agree hona chahiye.

### Gate kya karta hai, aur kya nahi

- Server Privy ka signed access token verify karta hai aur short-lived HttpOnly PerpsX session banata hai. Protected pages aur first-party APIs har request par entitlement check karte hain; database/config issue ho toh access deny hota hai.
- PerpsX order browser se seedha Polymarket ko jaata hai. Gate PerpsX pages aur APIs ko control karta hai; Polymarket account revoke nahi karta, dusri apps ko block nahi kar sakta, aur direct Polymarket interaction rokne ki guarantee nahi deta.
- Landing, docs, status aur health public rehte hain. Existing Rewards join/points/referrals alag hain. Email verification/unsubscribe callbacks chal sakte hain; email settings aur account sync protected hain.
- Waitlist nahi hai. Tester admit karne ka tareeqa: private invite code banao aur selected user ko bhejo. Public signup ya public invite distribution alag launch decision hai.
# Blog publishing

Operators manage editorial content at `/studio`; public articles are served at `/blog`. Blog records and append-only change snapshots use the existing Neon database through additive schema migration 15. Drafts and scheduled content are excluded from public pages and the sitemap until their UTC publication time. Do not delete blog history rows or manually publish by direct SQL.

Article images require the optional dedicated R2 media configuration documented in `PRODUCTION-ENV.md`. If uploads report media not configured, text publishing remains available; configure the separate bucket and scoped token before enabling uploads. Do not reuse backup bucket settings. The app server proxies uploads after operator authorization, validates MIME signature, and enforces a 4 MB limit.


## Affiliate intelligence (disabled by default)

See [the implementation, source-boundary and rollout report](AFFILIATES.md) before enabling this subsystem. Its schema is explicitly applied with `npm run affiliates -- migrate` and is excluded from automatic Rewards migrations. Trading does not depend on the affiliate worker. Rollback disables the flags/stops the worker while retaining audit/ledger records.

For a production-environment build before switching traffic, run `npm run deploy:production -- --skip-domain`. This retains all source/preflight checks and leaves existing aliases in place. Inspect and smoke the staged READY URL, then use `vercel promote <exact-staged-url> --yes` only after release acceptance.


## Receipt collector HTTP 401/403 recovery

A healthy website does not imply a healthy receipt collector. On 8 November 2026 the collector stopped after repeated startup HTTP 401 failures exhausted Fly's ten automatic restart attempts. Rejected credentials can be expired or revoked; a restart with the same rejected credentials does not renew them.

The recovery implementation keeps the process alive and marks authentication unavailable while retrying rejected credentials at five-minute intervals. Temporary API/rate-limit/network failures retry after one minute. Account mismatches and unsupported responses still fail closed. No receipts are ingested before account verification. This behavior requires deploying the updated worker image; deploying the web app alone does not update Fly.

1. In Admin → Attribution, inspect the actual last error and last reconciliation. A matching old summary or equal old sequences do not prove fresh coverage.
2. A team operator with the registered builder owner's wallet must coordinate replacement of any unlabelled proxy in use. Create worker credentials once and move proxy/secret directly into the Fly secret manager. Never paste them into chat, source or logs. Preserve the database URLs, configured builder account and stable trader hash secret. No builder fee change is needed.
3. Restart the intended primary worker after updating credentials. Keep the standby stopped. Verify successful account authentication, overlapping REST/deep backfill, sequence catch-up and fresh summary reconciliation before publishing data. Do not interpret an unverified interval as zero volume.
4. Record the expiry shown by credential provisioning and renew before it. A process retry cannot mint new owner-authorized credentials. A cancelled/invalid owner authorization must remain an actionable operator issue.

The dashboard now distinguishes historical sequence parity from fresh REST coverage and provides explicit credential-recovery guidance. It makes no fixed claim that configured builder fees are zero.
