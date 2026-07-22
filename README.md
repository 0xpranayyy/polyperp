# PerpsX

**Institutional-grade perpetual futures interface for Polymarket Perps on Polygon mainnet.**

PerpsX is a production web terminal: wallet session auth, live markets, CLOB order entry (including TP/SL), portfolio & funding history, deposits/withdrawals, risk controls, observability, and CI against Polymarket production APIs.

> Trading perpetuals involves substantial risk of loss. PerpsX is a frontend — it does not custody funds or operate the matching engine. Execution is via Polymarket Perps.

---

## Product surface

| Area | Capabilities |
|---|---|
| **Markets** | Live instruments, tickers (WS with poll fallback), asset-class sparklines |
| **Trade** | Market / limit · GTC / IOC / FOK · post-only · reduce-only · leverage · isolated/cross · attach TP/SL · size % presets |
| **Positions** | Close / 50% reduce · position TP/SL · liq price & distance · near-liq alerts |
| **Orders** | Cancel · cancel-all (market or account) |
| **Wallet** | pUSD deposit / withdraw with retries, status polling, ledger CSV |
| **History** | Fills + funding · CSV export |
| **Risk & ops** | Session expiry + renew · Viewer/Trader roles · local audit trail · Sentry · staging banner · feature flags |

---

## Architecture

```
┌─────────────────────┐     HTTPS / WSS      ┌──────────────────────────────┐
│  PerpsX (Next.js)   │ ──────────────────▶  │  Polymarket Perps API        │
│  Privy + wagmi      │                      │  api.perpetuals.polymarket.com│
│  @polymarket/client │ ◀──────────────────  │  Matching · margin · funding │
└─────────────────────┘                      └──────────────────────────────┘
         │
         │ optional (local demo)
         ▼
┌─────────────────────┐
│  @polyperp/api      │  Local CLOB + margin engine (dev / smoke only)
└─────────────────────┘
```

**Default mode:** mainnet Polymarket Perps (no local API required).  
**Optional:** `NEXT_PUBLIC_USE_LOCAL_API=true` for the in-repo CLOB stack.

---

## Monorepo layout

```
apps/web/                 Next.js 15 trading UI (PerpsX)
apps/api/                 Optional local CLOB API
packages/shared/          Types, margin math, EIP-712 helpers
packages/sdk/             Thin TS client for the local API
contracts/                Foundry — MockPUSD / CollateralVault (local settlement experiments)
scripts/                  Mainnet smoke test, vault deploy helpers
.github/workflows/        CI — typecheck, build, mainnet smoke
```

---

## Requirements

- Node.js **20+**
- npm 10+ (workspaces)
- Optional: [Foundry](https://book.getfoundry.sh/) for contracts

---

## Quick start

```bash
git clone <your-remote>
cd polyperp
npm install
cp apps/web/.env.local.example apps/web/.env.local
# Edit apps/web/.env.local — at minimum NEXT_PUBLIC_PRIVY_APP_ID
npm run dev -w @polyperp/web
```

| Service | URL |
|---|---|
| Web | http://localhost:3000 |
| Local API (optional) | http://localhost:4000 |
| Relayer status | http://localhost:3000/api/relayer/status |

Full stack (local API + web):

```bash
npm run dev
```

---

## Environment

Copy `apps/web/.env.local.example` → `apps/web/.env.local`.

| Variable | Exposure | Purpose |
|---|---|---|
| `NEXT_PUBLIC_PRIVY_APP_ID` | Client | Privy wallet login |
| `NEXT_PUBLIC_RPC_URL` | Client | Polygon JSON-RPC |
| `NEXT_PUBLIC_SENTRY_DSN` / `SENTRY_DSN` | Optional | Error reporting |
| `NEXT_PUBLIC_STAGING` | Optional | Staging banner |
| `NEXT_PUBLIC_FF_*` | Optional | Feature flags (advanced orders, multi-account, audit, CSV, notifications) |
| `POLYMARKET_RELAYER_KEY` | **Server only** | Gasless relayer (never `NEXT_PUBLIC_*`) |
| `POLYMARKET_RELAYER_ADDRESS` | **Server only** | Relayer key owner |
| `POLY_BUILDER_API_KEY` / `POLY_BUILDER_SECRET` / `POLY_BUILDER_PASSPHRASE` | **Server only** | Polymarket Builders Program order attribution — signs requests in `/api/builder/sign` (never `NEXT_PUBLIC_*`) |
| `POLYMARKET_BUILDER_CODE` | **Server only** | PerpsX's builder identifier |
| `NEXT_PUBLIC_BUILDER_ATTRIBUTION_ENABLED` | Client | Flips attribution on once the `POLY_BUILDER_*` vars above are set |
| `NEXT_PUBLIC_USE_LOCAL_API` | Optional | Point UI at local `@polyperp/api` |

**Security rule:** Relayer and builder credentials must never be bundled into the browser. Status is exposed only as `{ gaslessEnabled }` via `GET /api/relayer/status` and `{ attributionEnabled }` via `GET /api/builder/status`.

---

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Local API + web |
| `npm run build` | Build shared, API, web |
| `npm run typecheck` | Shared build + API/web `tsc --noEmit` |
| `npm run smoke:mainnet` | Public Polymarket Perps health (instruments + BTC book) |
| `npm run ci` | typecheck → web build → mainnet smoke |

---

## CI / CD

GitHub Actions (`.github/workflows/ci.yml`) on every push and pull request:

1. Install (`npm ci`)
2. Typecheck shared / API / web
3. Production build of `@polyperp/web`
4. `smoke:mainnet` against Polymarket production

---

## Security & compliance

- Wallet-only mainnet auth (Privy); no email/password for production path
- Session credentials stored locally with expiry; trade blocked when expired; renew path in UI
- Server-only relayer secrets; optional Sentry
- Terms / Privacy pages; onboarding risk + ToS acknowledgment
- Honest KYC posture: PerpsX does not perform identity verification

See [SECURITY.md](./SECURITY.md) for reporting guidance.

---

## Development standards

See [CONTRIBUTING.md](./CONTRIBUTING.md).

---

## License

Proprietary — © PerpsX / 0xPranayy. All rights reserved unless otherwise stated in a separate license grant.

Contracts under `contracts/lib/` retain their upstream licenses (MIT / Apache-2.0 as applicable).
