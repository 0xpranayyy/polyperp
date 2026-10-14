# Production launch: environment and setup

Everything to configure before PerpsX goes live. Values never go in this file, in chat, or in the repository: they go in Vercel → Project → Settings → Environment Variables (scope **Production** unless noted) and in the team password manager.

Work top to bottom. `apps/web/.env.example` describes each variable in more detail.

## 1. Required

Without these, the app does not work or a launch-critical feature is off.

| Variable | What it is | Where to get it | Notes |
|---|---|---|---|
| `NEXT_PUBLIC_PRIVY_APP_ID` | Wallet login | dashboard.privy.io | Already set |
| `NEXT_PUBLIC_RPC_URL` | Polygon RPC | `https://polygon.drpc.org` or a paid RPC | Must **not** be `polygon-rpc.com` (dead) |
| `NEXT_PUBLIC_APP_URL` | Canonical site URL | `https://www.perpsxdex.xyz` | Used by sitemap, share links, emails |
| `POLY_BUILDER_API_KEY` | Builder credentials (wallet setup, gasless funding) | polymarket.com/settings?tab=builder | **Missing in Production today.** Use production-only keys, not the dev ones |
| `POLY_BUILDER_SECRET` | ″ | ″ | Server only |
| `POLY_BUILDER_PASSPHRASE` | ″ | ″ | Server only |
| `POLYMARKET_BUILDER_CODE` | Public builder code | Same page | |
| `REWARDS_JWT_SECRET` | Signs wallet sign-in cookies | `openssl rand -base64 48` | 32+ characters; rotating it signs everyone out |
| `DATABASE_URL` | Postgres for Rewards, email, sync, audit | Vercel Marketplace → Neon | Never `pglite:` in production |
| `GEO_BLOCKED_COUNTRIES` | Blocked jurisdictions (ISO codes, comma separated) | **Counsel** + Polymarket's restricted list | Empty blocks nothing |

## 2. Email

| Variable | Notes |
|---|---|
| `RESEND_API_KEY` | **Sending access only**, domain `perpsxdex.xyz`. Already in Preview and Development |
| `EMAIL_FROM` | `PerpsX <hello@perpsxdex.xyz>` (domain already verified in Resend) |
| `EMAIL_REPLY_TO` | Optional: a monitored inbox |
| `CRON_SECRET` | `openssl rand -hex 24`. Price-alert emails while the app is closed |

Price-alert emails run from Vercel Cron every 5 minutes (`apps/web/vercel.json`, Pro plan). Vercel sends `Authorization: Bearer $CRON_SECRET` itself and crons work behind Deployment Protection; nothing else to set up.

## 3. Operations and team

| Variable | Notes |
|---|---|
| `ADMIN_ADDRESSES` | Team wallets that can view `/admin` |
| `OPERATOR_ADDRESSES` | Wallets that can also pause trading and send product updates |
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
| `GOOGLE_SITE_VERIFICATION` | Google Search Console → add `https://www.perpsxdex.xyz` → HTML tag method → the `content` value |
| `BING_SITE_VERIFICATION` | Bing Webmaster Tools → meta tag method (or import from Search Console instead) |

After the deploy, submit `https://www.perpsxdex.xyz/sitemap.xml` in both, and check a market page with Google's Rich Results Test.

## 5. Feature flags (decide per launch)

| Variable | Default | Turn on when |
|---|---|---|
| `REWARDS_ENABLED` + `NEXT_PUBLIC_FF_REWARDS` | `false` | Counsel has reviewed `/legal/rewards` and the database is set up |
| `NEXT_PUBLIC_FF_CARD_ONRAMP` | `false` | Funding is enabled in the Privy dashboard |
| `NEXT_PUBLIC_FF_ANALYTICS` | `false` | Web Analytics is enabled in Vercel |
| `NEXT_PUBLIC_BUILDER_ATTRIBUTION_ENABLED` | unset | Leave unset in production |
| `PERPS_BUILDER_FEE_ENABLED` | `false` | Polymarket has registered and enabled the PerpsX Perps builder, confirmed the fee cap and terms in writing, `/legal/fees` and the Terms are approved by counsel, and the two settings below are set |
| `PERPS_BUILDER_ADDRESS` | unset | The builder **account address** registered with Polymarket Perps (0x + 40 hex). Not the bytes32 `POLYMARKET_BUILDER_CODE` |
| `PERPS_BUILDER_FEE_RATE` | unset | Fraction of filled notional, e.g. `0.0002` = 0.02%. Refused above `0.001` (typo guard) or above Polymarket's cap |
| `PERPS_BUILDER_FEE_REQUIRED` | `false` | New positions need the trader's approval. Closing, reduce-only and cancels never do. Off = traders who do not approve trade without the fee |

The builder fee is charged on every fill of a session tagged with the builder, including closes, but only for traders who approved it with a signature (Settings → Trading shows and revokes it). Traders pay the lower of Polymarket's cap and **the rate they approved**, not the configured rate. Changing `PERPS_BUILDER_FEE_RATE` asks everyone to approve the new rate. Until they do, traders who approved an earlier rate keep paying it (lowering the rate does not lower their fee until they re-approve), traders who never approved pay nothing, and in required mode neither can open new positions. Settings and the order ticket show the rate each trader actually pays. Pause it instantly with `opsPauseBuilderFee` (RUNBOOK → Pause switches). Live state: the `/admin` status strip.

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
| `BACKUP_PG_MAJOR` | Variable | Postgres major version of the Neon database, default `17` |
| Branch protection on `master` | Setting | Pull request, passing CI, no force pushes (needs GitHub Pro/Team for private repos) |

## 8. Outside the code

- **Neon**: production database on a paid plan with the longest history retention it allows, and the production branch protected. Run `npm run rewards:migrate` (the app also migrates on first use), then `npm run rewards:verify`. See RUNBOOK → Rewards data.
- **Privy**: add `https://www.perpsxdex.xyz` (and `perpsxdex.xyz`) to allowed origins; enable funding if the card on-ramp is on.
- **Resend**: domain `perpsxdex.xyz` is verified. Delete the leaked full-access key `re_PX71…`.
- **Polymarket**: confirm the builder fee setting; ask the team about the per-wallet session-key limit.
- **Legal**: blocked-country list; Terms sections marked for counsel; privacy contact; postal address for marketing email if required.

## 9. Launch steps

1. Set everything in sections 1–4 for **Production**.
2. Merge PR #8 after the checklist in it is complete.
3. Production deploys from `master` are switched off in `apps/web/vercel.json`. To release, remove the `git.deploymentEnabled` block in a reviewed pull request, or deploy deliberately with `vercel --prod`, with the owner's go-ahead.
4. After the deploy:
   - Check `/admin` → System: every service healthy and every configuration item set.
   - Send one product-update test to yourself.
   - Check `/admin` → Data & backups: last backup and drill healthy.
   - **Price-alert cron:** while Vercel Password Protection was on, `/api/cron/price-alerts` never ran (no invocations in the logs). After removing the password, confirm within 10 minutes: `vercel logs --environment production --no-branch --since 15m --query price-alerts` must show runs every 5 minutes.
5. Remove Vercel Password Protection only on launch day, after the checks above that need it on.
6. Watch Sentry and `/admin` for the first hour.
