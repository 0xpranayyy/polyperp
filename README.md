# PerpsX

**A professional trading terminal for Polymarket Perps.**

PerpsX is a web interface for trading perpetual futures on [Polymarket Perps](https://polymarket.com): crypto, equities, indices and commodities, from one pUSD account. It is non-custodial: users sign with their own wallet, orders execute on Polymarket, and PerpsX never holds keys or funds.

> Trading perpetual futures carries a substantial risk of loss. PerpsX is an interface; matching, margin and settlement are operated by Polymarket.

---

## Product

| Area | Capabilities |
|---|---|
| **Markets** | Live instruments and tickers, screener, funding history, public market pages, watchlist, search |
| **Terminal** | Market and limit orders, GTC / IOC / FOK, post-only, reduce-only, leverage, isolated or cross margin, attached TP/SL, slippage cap |
| **Advanced orders** | Scale (ladder) orders, TWAP with pause and resume, size by risk |
| **Chart** | Candles with MA, EMA, Bollinger Bands, volume, RSI and MACD; horizontal lines and trendlines; entry, liquidation, order and TP/SL lines |
| **Order book** | Price grouping, depth chart, recent trades |
| **Positions** | Partial and limit close, margin add / remove, liquidation distance, dead-man switch |
| **Account** | Realized PnL history, trade journal with notes and tags, portfolio stress test, funding payments, fills, CSV export, Polymarket notifications |
| **Funding** | pUSD deposits and withdrawals, multichain bridge deposits, gasless Polymarket wallet setup for new users |
| **Alerts** | Price alerts, fill and liquidation sounds, browser notifications |
| **Rewards** | Optional points program with tiers, quests and referrals (feature-flagged) |
| **Sharing** | PnL cards for positions and trades, with referral links |
| **Sync** | Optional cross-device sync of chart drawings, alerts, indicators and journal notes |

---

## Architecture

```
 Browser (Next.js app)                      PerpsX server routes (Next.js, Node)
 ─────────────────────                      ────────────────────────────────────
 Privy wallet login                         /api/funding/*   wallet sign-in + relayer request signer
 @polymarket/client  ───── trading ─────▶   /api/rewards/*   points ledger (optional)
   Perps session (REST + WebSocket)         /api/sync/*      synced preferences (optional)
                                            /api/ops/status  operator pause switches
          │                                          │
          ▼                                          ▼
 Polymarket Perps API, relayer               Postgres (Neon) · Builder credentials
```

- **Trading** goes straight from the browser to Polymarket with the user's own session. The PerpsX server is not in the order path.
- **Wallet setup and gasless funding** use a separate client whose relayer requests are signed by `/api/funding/sign`. The route requires a wallet sign-in and only signs a fixed allow-list of operations for that user's own wallet (see `apps/web/src/lib/server/funding/policy.ts`). Builder secrets never reach the browser.
- **Rewards and sync** are optional server features backed by Postgres and a wallet sign-in (SIWE) session cookie.

---

## Repository layout

```
apps/web/            Next.js 15 application (UI and server routes)
apps/api/            Local CLOB and margin engine for development
packages/shared/     Shared types, precision and margin math, rewards scoring
packages/sdk/        TypeScript client for the local API
contracts/           Foundry experiments (local settlement helpers)
scripts/             Mainnet smoke test, database migration, deploy helpers
docs/                Product documentation and the operations runbook
```

---

## Getting started

Requirements: Node.js 20+, npm 10+.

```bash
npm install
cp apps/web/.env.example apps/web/.env.local   # set NEXT_PUBLIC_PRIVY_APP_ID at minimum
npm run dev -w @polyperp/web                     # http://localhost:3000
```

The app runs against Polymarket mainnet by default. `npm run dev` also starts the optional local API on port 4000.

Configuration is documented inline in [`apps/web/.env.example`](apps/web/.env.example). Variables prefixed `NEXT_PUBLIC_` are shipped to the browser; all credentials are server-only.

---

## Quality gates

| Command | What it checks |
|---|---|
| `npm run typecheck` | TypeScript across shared, API and web |
| `npm run lint` | ESLint (Next.js rules), zero warnings allowed |
| `npm test` | Unit tests for shared math and the web app, including server routes on an in-memory Postgres |
| `npm run build -w @polyperp/web` | Production build |
| `npm run smoke:mainnet` | Read-only health check against Polymarket's public API |
| `npm run ci` | All of the above |

GitHub Actions runs these on every pull request, plus a production dependency audit. Dependabot proposes dependency updates weekly.

---

## Operations

Operators can pause new orders or wallet setup and show a site-wide notice without a code change. See [`docs/RUNBOOK.md`](docs/RUNBOOK.md) for incident procedures, key rotation and releases.

## Security

See [`SECURITY.md`](SECURITY.md) for the trust model and how to report a vulnerability.

## Contributing

See [`CONTRIBUTING.md`](CONTRIBUTING.md).

## License

Proprietary. © PerpsX. All rights reserved. Third-party code under `contracts/lib/` keeps its upstream license.
