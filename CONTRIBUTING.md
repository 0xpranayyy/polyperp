# Contributing to PerpsX

## Principles

1. **Mainnet-first** — default path is Polymarket Perps production; local API is optional.
2. **No secrets in git** — use `.env.local` (gitignored) and server-only env vars for relayer keys.
3. **Typed & CI-clean** — `npm run typecheck` and `npm run ci` must pass before merge.
4. **Honest UX** — no fake KYC, no silent auth failures; session expiry must block trading.

## Setup

```bash
npm install
cp apps/web/.env.local.example apps/web/.env.local
npm run typecheck
npm run smoke:mainnet
```

## Branching

- `master` / `main` — stable
- Feature branches: `feat/…`, `fix/…`, `chore/…`

## Commit messages

Use concise, imperative subjects:

```
feat(web): add cancel-all for open orders
fix(session): block trade when credentials expired
chore(ci): add mainnet smoke job
```

Do not add tooling co-author trailers unless you personally intend to.

## Pull requests

- Summary of **why**
- Test plan checklist (`typecheck`, smoke, manual wallet/session if auth-related)
- Screenshots for UI changes when useful

## Code layout

| Path | Own |
|---|---|
| `apps/web/src/lib/polymarket/` | SDK session, orders, adapters |
| `apps/web/src/lib/api.ts` | UI-facing API façade |
| `apps/web/src/components/` | Presentational + panels |
| `packages/shared` | Cross-package types & math |

## Contracts

```bash
cd contracts
forge install   # if submodules missing
forge test
```

Do not commit `out/` or `cache/`.
