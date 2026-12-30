# Production launch: environment and setup

Everything to configure before PerpsX goes live. Values never go in this file, in chat, or in the repository: they go in Vercel → Project → Settings → Environment Variables (scope **Production** unless noted) and in the team password manager.

Work top to bottom. `apps/web/.env.example` describes each variable in more detail.

## 1. Required

Without these, the app does not work or a launch-critical feature is off.

| Variable | What it is | Where to get it | Notes |
|---|---|---|---|
| `NEXT_PUBLIC_PRIVY_APP_ID` | Wallet login | dashboard.privy.io | Already set |
| `NEXT_PUBLIC_RPC_URL` | Polygon RPC | `https://polygon.drpc.org` or a paid RPC | Must **not** be `polygon-rpc.com` (dead) |
| `NEXT_PUBLIC_APP_URL` | Canonical site URL | `https://perpsxdex.xyz` | Use the apex host consistently for sitemap, share links and emails |
| `POLY_BUILDER_API_KEY` | Builder credentials (wallet setup, gasless funding) | polymarket.com/settings?tab=builder | A Production variable exists (checked 22 Oct 2026; value not inspected). Verify it is a current production-only key; revoke any older exposed key |
| `POLY_BUILDER_SECRET` | ″ | ″ | Server only; verify key rotation/revocation status |
| `POLY_BUILDER_PASSPHRASE` | ″ | ″ | Server only; verify key rotation/revocation status |
| `POLYMARKET_BUILDER_CODE` | Public builder code | Same page | A Production variable exists; the separate Perps builder-address flow is configured independently |
| `REWARDS_JWT_SECRET` | Signs wallet sign-in cookies | `openssl rand -base64 48` | 32+ characters; rotating it signs everyone out |
| `DATABASE_URL` | Postgres for Rewards, email, sync, audit | Vercel Marketplace → Neon | Never `pglite:` in production |
| `GEO_BLOCKED_COUNTRIES` | Extra full-block country restrictions (ISO codes, comma separated) | Counsel | Polymarket's current full-block and close-only Perps policy is built in; this variable can only add restrictions. |
| `GEO_CLOSE_ONLY_COUNTRIES` / `GEO_CLOSE_ONLY_REGIONS` | Extra close-only jurisdictions | Counsel | Built-in policy also blocks funding and checks Polymarket's live `/api/geoblock` endpoint before each order. Close-only users may reduce exposure and cancel, but cannot open new positions. |

External bridge withdrawals use the Builder relayer only for Polymarket Deposit Wallet accounts when the three Builder credentials and funding-session secret are configured. That covers relayer gas for the pUSD transfer to the bridge; it does not remove Polygon network gas. Direct EOAs see a POL estimate and must have enough POL. Safe/Proxy relaying is not enabled unless separate official Relayer API credentials and a reviewed server-side signing path are configured. The PerpsX Builder Code is attribution and does not sponsor gas.

## 2. Email

| Variable | Notes |
|---|---|
| `RESEND_API_KEY` | **Sending access only**, domain `perpsxdex.xyz`. Already in Preview and Development |
| `EMAIL_FROM` | `PerpsX <hello@perpsxdex.xyz>` (domain already verified in Resend) |
| `EMAIL_REPLY_TO` | Optional: a monitored inbox |
| `CRON_SECRET` | `openssl rand -hex 24`. Price-alert emails while the app is closed |

Price-alert emails run every 30 minutes and status history is sampled hourly (`apps/web/vercel.json`, Pro plan). Vercel sends `Authorization: Bearer $CRON_SECRET` itself and crons work behind Deployment Protection; alert delivery can be delayed up to 30 minutes.

## 3. Operations and team

| Variable | Notes |
|---|---|
| `ADMIN_ADDRESSES` | Team wallets that can view `/admin` |
| `OPERATOR_ADDRESSES` | Wallets that can also pause trading and send product updates |
| `BETA_OPERATOR_ADDRESSES` | Beta invite management; these wallets stay read-only elsewhere in admin |
| `BETA_SESSION_KEY` | Sensitive random key, 32+ bytes; stable across deployments for beta sessions and referral-code encryption |
| `EDGE_CONFIG` | Connect an Edge Config store (Vercel → Storage); instant pause switches |
| `VERCEL_API_TOKEN` | Lets operators flip switches from `/admin`. Scoped to this team |
| `VERCEL_TEAM_ID` | `team_AiDzXlpbJlaTUdiURmhtrLSB` |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Vercel Marketplace → Upstash (free tier). Shared rate limits; the integration may set `KV_REST_API_*` instead, both work |
| `NEXT_PUBLIC_STATUS_MONITOR_URL` | Optional. URL of the external uptime monitor's public page; `/status` links to it (RUNBOOK → Status page) |
| `OPS_PAUSE_TRADING`, `OPS_PAUSE_WALLET_SETUP`, `OPS_PAUSE_BUILDER_FEE`, `OPS_NOTICE` | Leave `false`/empty at launch. Emergency fallback when Edge Config is not used |

## 4. Monitoring

| Variable | Notes |
|---|---|
| `SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN` | Project `perpsx-web` → Client Keys |
| `SENTRY_ORG` | `perpsx` |
| `SENTRY_PROJECT` | `perpsx-web` |
| `SENTRY_AUTH_TOKEN` | Organization token (`sntrys_`) for source-map upload during build |
| `SENTRY_READ_TOKEN` | Personal token (`sntryu_`) with org/project/issue **read** scopes, for the `/admin` error panel |

## 4b. Search engines

| Variable | Notes |
|---|---|
| `GOOGLE_SITE_VERIFICATION` | Google Search Console → add `https://perpsxdex.xyz` → HTML tag method → the `content` value |
| `BING_SITE_VERIFICATION` | Bing Webmaster Tools → meta tag method (or import from Search Console instead) |

After the deploy, submit `https://perpsxdex.xyz/sitemap.xml` in both, and check a market page with Google's Rich Results Test.

## 5. Feature flags (decide per launch)

| Variable | Default | Turn on when |
|---|---|---|
| `REWARDS_ENABLED` + `NEXT_PUBLIC_FF_REWARDS` | `false` | Counsel has reviewed `/legal/rewards` and the database is set up |
| `NEXT_PUBLIC_FF_CARD_ONRAMP` | `false` | Funding is enabled in the Privy dashboard |
| `NEXT_PUBLIC_FF_ANALYTICS` | `false` | Web Analytics is enabled in Vercel |
| `NEXT_PUBLIC_BUILDER_ATTRIBUTION_ENABLED` | unset | Leave unset in production |
| `PERPS_BUILDER_FEE_ENABLED` | `false` | Owner has approved optional 0.03% attribution for public launch. Set `true` only after deploying the consent UI and receipt-backed Rewards code. Traders must explicitly approve; declining does not block trading. |
| `PERPS_BUILDER_ADDRESS` | `0xa36adFc1075cf8B22093135ee93b57F6e4d24b61` | Perps builder account shown under Polymarket Settings → Builders → Perps. Do not use the profile's API-only account address (`0x2386…7ce6`) or the bytes32 `POLYMARKET_BUILDER_CODE` used by Bridge/CLOB. The web order attribution and receipt worker must use this same Perps builder address. |
| `PERPS_BUILDER_FEE_RATE` | `0.0003` | 0.03% per attributed notional, the owner-approved launch rate. The app shows the rate before asking for approval. |
| `PERPS_BUILDER_FEE_REQUIRED` | `false` | New positions need the trader's approval. Closing, reduce-only and cancels never do. Off = traders who do not approve trade without the fee |
| `BUILDER_ANALYTICS_READONLY_DATABASE_URL` | unset | Read-only access to authenticated Polymarket receipt rows and ingestion state; required by Rewards sync and admin analytics. |
| `PERPS_BUILDER_TRADER_HASH_SECRET` | unset | Stable HMAC key shared with the receipt worker so Rewards can match only the signed-in trader's fingerprint. Server-only. |
| `REWARDS_BUILDER_RECEIPT_SYNC_ENABLED` | `false` | Server kill switch. Enable only after worker health, DB grants, wallet matching, and public build are confirmed. |
| `NEXT_PUBLIC_REWARDS_FILL_SYNC_ENABLED` | `false` | Client polling switch for the server-side receipt sync endpoint. |


**Production configuration check — 24 October 2026:** Per user direction at that time, the builder fee was disabled and rate zero in Vercel Production. On 30 November 2026 the owner approved an optional 0.03% rate for public launch. The Production setting remains unchanged until the updated consent UI and receipt-backed Rewards release is deployed. Polymarket's own trading fees, funding payments and any network/provider costs remain separate. `PERPS_BUILDER_FEE_REQUIRED=false` means users who decline continue trading without attribution; their fills do not earn PerpsX Rewards points. Existing accepted orders may retain saved builder terms; do not cancel a user's orders without authorization.

### Builder earnings collector

The private receipt collector runs as a separate, single-replica Node 24 worker; it is not a Vercel function and never handles orders or signing. Its process uses the Perps account proxy credentials (not `POLY_BUILDER_*`) and a restricted direct Postgres URL. Set `BUILDER_ANALYTICS_DATABASE_URL`, `PERPS_BUILDER_PROXY`, and `PERPS_BUILDER_SECRET` only in the worker host. The web app uses its restricted `BUILDER_ANALYTICS_READONLY_DATABASE_URL`; set the same stable `PERPS_BUILDER_TRADER_HASH_SECRET` in the worker host and Vercel server environment for Rewards fingerprint matching. Never set either value as `NEXT_PUBLIC_*`. Follow RUNBOOK → Builder receipt analytics for the migration, database grants, startup check and reconciliation steps.

The worker verifies the credential account address against `PERPS_BUILDER_ADDRESS`, listens to private `builderFills`, and backfills overlapping REST windows with `earning_id` deduplication. It performs a daily 90-day backfill and compares receipt totals to Polymarket's settled earnings summary using the same `as_of_sequence`, grouped by fee asset. Trader addresses are HMAC-fingerprinted before storage. Keep the fingerprint key stable; changing it makes historical unique-trader counts incomparable. The `/admin` Attribution tab reports attributed receipts only, not all PerpsX or venue activity. Treat fees as reconciled only when the displayed asset-level fill and fee checks match.

## 6. Never set in production

| Variable | Why |
|---|---|
| `GEO_DEV_COUNTRY` | Local testing only |
| `EMAIL_PREVIEW` | Exposes `/emails-preview` |
| `NEXT_PUBLIC_USE_LOCAL_API`, `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_WS_URL` | Point the app at the local development API |
| `NEXT_PUBLIC_STAGING` | Shows the staging banner |
| `NEXT_DIST_DIR` | Local multi-server builds only |
| `POLYMARKET_RELAYER_KEY`, `POLYMARKET_RELAYER_ADDRESS` | No longer used. **Delete them from every Vercel environment** |

Vercel sets `VERCEL`, `VERCEL_ENV`, `VERCEL_REGION`, `VERCEL_GIT_COMMIT_SHA`, `VERCEL_GIT_COMMIT_REF` and `NEXT_PUBLIC_VERCEL_ENV` itself.

## 7. GitHub (repository settings)

| Name | Kind | Notes |
|---|---|---|
| `BACKUPS_ENABLED` | Variable | `true` to run the daily database backup and the monthly restore drill |
| `BACKUP_DATABASE_URL` | Secret | The read-only `backup_reader` role, **direct** (not pooled) connection |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` | Secret | Cloudflare R2 token limited to the backup bucket (Object Read & Write) |

### Blog article media (optional)

The `/studio` article image uploader uses a separate Cloudflare R2 bucket and token. It never reads the backup variables above. Create a dedicated bucket and a token restricted to that bucket, enable public reads only through the selected media domain, then configure these web-project variables:

| Variable | Secret? | Purpose |
| --- | --- | --- |
| `R2_MEDIA_ACCOUNT_ID` | No | Cloudflare account identifier for the article-media bucket |
| `R2_MEDIA_ACCESS_KEY_ID` | Yes | Bucket-scoped article-media write credential |
| `R2_MEDIA_SECRET_ACCESS_KEY` | Yes | Secret for that dedicated write credential |
| `R2_MEDIA_BUCKET` | No | Dedicated article-media bucket name |
| `R2_MEDIA_PUBLIC_BASE_URL` | No | HTTPS public media domain/base path; no query string |
| `NEXT_PUBLIC_R2_MEDIA_PUBLIC_BASE_URL` | No | Same public base URL, used by the studio preview renderer |

Keep these unset until the dedicated bucket and domain are ready. Text-only articles remain available; image uploads fail clearly. The uploader is proxied through the operator-authenticated application, accepts PNG/JPEG/WebP only, validates file signatures, and caps uploads at 4 MB. Never point it at the database-backup bucket or reuse backup credentials.
| `BACKUP_PG_MAJOR` | Variable | Postgres major version of the Neon database, default `17` |
| Branch protection on `master` | Setting | Pull request, passing CI, no force pushes (needs GitHub Pro/Team for private repos) |

## 8. Outside the code

- **Neon**: production database on a paid plan with the longest history retention it allows, and the production branch protected. Run `npm run rewards:migrate` (the app also migrates on first use), then `npm run rewards:verify`. See RUNBOOK → Rewards data.
- **Privy**: allow `https://perpsxdex.xyz` as the canonical origin. Keep `www` only if it is intentionally supported and redirects to the apex; enable funding only if the on-ramp is part of launch.
- **Resend**: domain `perpsxdex.xyz` is verified. Revoke and rotate the previously disclosed full-access key; confirm the replacement is limited to the required sending scope and the old key no longer works.
- **Polymarket**: confirm the per-wallet session-key limit. For Perps builder attribution, separately verify address enablement, trader approval, a matched fill and its earnings receipt; CLOB builder status is not proof of Perps attribution.
- **Legal/product**: configure the approved blocked-country list and verify order-level enforcement; confirm the monitored privacy contact and approved launch access mode. Legal review is reported complete by the founder; do not invent restricted-country values.

## 9. Launch steps

1. Resolve Vercel billing/account blocks. Confirm the team-approved launch mode, canonical apex and DNS/TLS. Keep project SSO on while preparing.
2. Reconcile this checklist against Production variable names and values in Vercel without copying secrets into docs or chat. Confirm key rotation/revocation and the counsel-approved jurisdiction list; do not proceed if either is unknown.
3. Review and merge one release candidate to the protected release branch with CI green. Confirm schema migrations and backup status; deploy while SSO remains on.
4. With SSO on, verify `/status`, `/api/health`, `/admin` roles, pause switches, database migration/integrity, backup freshness/restore drill, email test and scheduled jobs. Confirm unauthenticated admin and cron requests are rejected.
5. Run controlled, bounded wallet tests: create/connect, deposit, order, fill, cancel, close, margin changes and withdrawal/settlement. Reconcile exchange orders, positions and fills; verify alerts and error handling. Do not use a high-value wallet for first acceptance checks.
6. Confirm the geo restriction is enforced by the order path, not only by page navigation. Run an approved load test and incident/pause rehearsal; verify vendor quotas and monitoring alerts.
7. Make and record a go/no-go decision. Only then change project-wide SSO/access settings to the approved beta or public mode; confirm both `https://perpsxdex.xyz` and the Vercel alias behave as intended.
8. Watch Sentry, `/admin`, provider status and support reports during the launch window. Pause new exposure if order state, funding, market data or reconciliation becomes unreliable; keep position-reducing/closing paths available where safe.
