# Operations runbook

Procedures for running PerpsX in production. Keep this document short and current; update it after every incident.

## Pause switches

Two ways to flip them. Either one pausing is enough.

1. **Instant (preferred): Vercel Edge Config.** Vercel → Storage → the project's Edge Config → Items. Set `opsPauseTrading`, `opsPauseWalletSetup` (true/false) or `opsNotice` (text). The server sees the change within about 10 seconds; no deploy.
2. **Fallback: environment variables.** Vercel → Project → Settings → Environment Variables, change the value for Production, then **Redeploy** (about one minute).

Operators can also flip them from the team dashboard (`/admin` → Controls): a reason is required, and every change is recorded in the audit log. This needs `VERCEL_API_TOKEN`, `EDGE_CONFIG`, a database, and the operator's wallet in `OPERATOR_ADDRESSES`.

Open tabs pick up a change within a minute.

| Switch (Edge Config item / env variable) | Effect |
|---|---|
| `opsPauseTrading` / `OPS_PAUSE_TRADING=true` | Blocks new and position-increasing orders, including scale orders and TWAP slices. Closing positions, reduce-only orders and cancellations keep working. |
| `opsPauseWalletSetup` / `OPS_PAUSE_WALLET_SETUP=true` | `/api/funding/sign` returns 503: no new Polymarket wallets and no gasless funding. New users wait instead of falling back to their bare wallet. |
| `opsNotice` / `OPS_NOTICE="…"` | Shows a banner on every page (max 280 characters). |

Check the live state at `/api/ops/status`. To resume, set the items to `false` (and any env switch to `false`, then redeploy).

Polymarket stays reachable directly at polymarket.com, so a pause never traps a user's funds.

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

Two layers protect the database (Rewards, email subscriptions, synced preferences, audit log):

1. **Neon point-in-time restore.** Restore the database to any moment inside the plan's history window (short on the free plan, longer on paid plans). Neon → Branches → Restore. Restore into a new branch first, check it, then switch.
2. **Daily encrypted backup** (`.github/workflows/db-backup.yml`). A `pg_dump` at 02:30 UTC, encrypted with AES-256, kept 30 days as a private workflow artifact. Enable it with the repository variable `BACKUPS_ENABLED=true` and the secrets `BACKUP_DATABASE_URL` (a read-only role) and `BACKUP_PASSPHRASE` (stored in the password manager; without it the backups cannot be opened). Run it once by hand (Actions → Database backup → Run workflow) and check the artifact.

**Restore from a backup file:**

```bash
gpg --decrypt perpsx-db-2026-10-10T0230Z.dump.gpg > db.dump
pg_restore --no-owner --no-privileges --clean --if-exists --dbname "$TARGET_DATABASE_URL" db.dump
```

Restore into a fresh Neon branch, check it, then point `DATABASE_URL` at it. Test a restore every quarter. Delete decrypted dumps after use: they contain email addresses.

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

**Restore drill (monthly):** restore the latest backup into a new Neon branch, run `rewards:verify` against it, and compare its account count and ledger points with production. Record the result in the operations log.

**What is not in the database:** positions, balances, orders and trade history live on Polymarket and are never lost by a PerpsX outage. Browser-only data (journal notes without sync, chart drawings, alerts) lives on the user's device unless they turn on sync.
