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

## Status page and uptime monitoring

- **Public page:** `/status` (linked in the footer). Shows trading (Polymarket Perps), wallet setup (relayer), the Polygon network and the PerpsX database, each with 90-day uptime bars, plus open and recent incidents. Pause switches appear there automatically (for example "Trading: Paused by PerpsX").
- **History:** Vercel Cron calls `/api/cron/status` every 5 minutes (`CRON_SECRET`) and stores daily counts per component (`status_daily`, kept 120 days) and the latest result (`status_latest`). Until it runs, the page shows a live check and "No history yet". Like the other crons, it cannot reach the app while Vercel Password Protection is on.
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

**Production deploys are switched off in code until launch.** `apps/web/vercel.json` sets `git.deploymentEnabled` to `false` for `master` and `main`, so pushes and merges there do not deploy production. To release: remove that block in a reviewed pull request (or deploy deliberately with `vercel --prod`), with the owner's explicit go-ahead.

1. Every change lands through a pull request with passing CI (lint, typecheck, tests, build, audit) and one approving review.
2. Check the Vercel preview deployment of the pull request: landing, markets, `/trade/6`, wallet and settings, on desktop and a phone.
3. Merge to `master`; Vercel deploys production.
4. Smoke production: pages load, live prices stream, `/api/ops/status` responds, `npm run smoke:mainnet` passes.
5. Watch Sentry for 30 minutes after release.

**Rollback.** Vercel → Deployments → previous production deployment → **Promote to Production**. This is instant; follow up with a revert commit so `master` matches production.

## Access and secrets

- Secrets live only in Vercel environment variables and the team password manager. Never in chat, email or the repository.
- Hardware-key two-factor authentication on GitHub, Vercel, Neon, Privy, the domain registrar, email and the Polymarket builder account.
- At least two administrators on every service; accounts belong to the company, not individuals.
- When someone leaves: remove their access the same day and rotate any secret they could read.
- Rotate builder credentials and session secrets at least every six months, and immediately after any suspected exposure.

## Backups

Three layers protect the database (Rewards, email subscriptions, synced preferences, audit log):

1. **Neon point-in-time restore**, 7 days on the Launch plan. Neon → Branches → Restore. Restore into a new branch first, check it, then switch. The `main` branch is protected.
2. **Daily backup to Cloudflare R2**, run by the separate Vercel project `perpsx-backup` (`apps/backup`, cron 02:30 UTC → `/api/backup`). It exports every table with the read-only `backup_reader` role in one consistent snapshot, as chunks of Postgres's own JSON with a SHA-256 each, writes `manifest.json` last, then reads every object back and compares. Bucket `perpsx-db-backups`: private, lock rule makes everything under `daily/` undeletable for 90 days, lifecycle removes it after 120. Not encrypted by us (owner decision, 2026-10-12); R2 encrypts at rest and the token is limited to the bucket. Backups contain email addresses: treat the bucket and any downloaded file as personal data.
3. **Daily restore drill** (same project, 04:00 UTC → `/api/drill`): restores the newest backup into an empty in-memory Postgres, checks checksums, row counts and `rewards:verify`, and fails if the newest backup is over 30 hours old. This is also the alarm for a backup that silently did not run.

Failures of either job email `ALERT_EMAIL` (via Resend). Vercel → `perpsx-backup` → Logs shows every run. Environment of that project: `DATABASE_URL` (backup_reader, direct host), `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `CRON_SECRET`, `RESEND_API_KEY`, `EMAIL_FROM`, `ALERT_EMAIL`. The project has no git deployments; deploy it with `vercel deploy --prod` from `apps/backup`.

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
