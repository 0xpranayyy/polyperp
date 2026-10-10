# Contributing

## Setup

```bash
npm install
cp apps/web/.env.example apps/web/.env.local
npm run dev -w @polyperp/web
```

## Principles

1. **Non-custodial.** Keys and funds never touch PerpsX servers. Any server route that signs or authorizes must be authenticated and allow-listed.
2. **Accurate over impressive.** Show `—` when a number is unknown; never estimate a value the venue reports.
3. **Mainnet is production.** Real-value testing only with an approved test wallet and amount.
4. **No secrets in git.** Configuration goes in `.env.local`; see `apps/web/.env.example`.

## Workflow

- Branch from `master`: `feat/…`, `fix/…`, `chore/…`, `docs/…`.
- Open a pull request early; keep it focused on one change.
- CI must pass (`npm run ci` locally runs the same checks) and one reviewer must approve.
- Changes to `apps/web/src/lib/server/funding/` or any other route that signs or authorizes need a second reviewer.
- Squash-merge with a clear title.

## Commit messages

Imperative subject, 72 characters or fewer, with a body that explains why when it is not obvious:

```
Pause new orders from an operator switch

Closing and reduce-only orders stay available so a pause never traps a
position. Read from server env so no code change is needed in an incident.
```

## Code

- TypeScript strict; no `any`. ESLint must report zero warnings.
- Pure logic goes in `lib/` with unit tests next to it (`*.test.ts`).
- Server-only modules import `server-only`.
- Zustand selectors must return stable values (select the array, filter in `useMemo`).
- Match the surrounding code: naming, comment density and idiom.

| Path | Contents |
|---|---|
| `apps/web/src/app/` | Routes and server route handlers |
| `apps/web/src/components/` | UI components |
| `apps/web/src/lib/` | Client logic, Polymarket adapters, stores |
| `apps/web/src/lib/server/` | Server-only modules (funding signer, rewards, sync, ops) |
| `packages/shared/` | Types and math shared across packages |

## Contracts

```bash
cd contracts
forge install
forge test
```
