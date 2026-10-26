# Security

## Reporting a vulnerability

Report security issues privately to the maintainers through GitHub's private vulnerability reporting on this repository. Do not open a public issue.

Please include a description and impact, steps to reproduce, the affected commit or environment, and a proof of concept if you have one (non-destructive, and never against other users' funds).

We aim to acknowledge reports within 72 hours and to share a remediation plan within 14 days for confirmed high-severity issues.

## Trust model

PerpsX is non-custodial. The design goal is that a full compromise of the PerpsX server cannot move a user's funds.

| Asset | Where it lives | Notes |
|---|---|---|
| Wallet keys | User's wallet or Privy | Never sent to PerpsX |
| Polymarket trading session | User's browser, scoped to the wallet | Expiry enforced; cleared by "Clear data" |
| Builder credentials (`POLY_BUILDER_*`) | Server environment only | Used by `/api/funding/sign`; never returned to the browser |
| Session signing secret | Server environment only | Signs HttpOnly sign-in cookies |
| Rewards and synced preferences | Postgres | Wallet address plus the user's own data; deletable by the user. The points ledger is append-only, enforced by database triggers; erasure is the only delete and leaves an anonymous record |

### Browser trading-session credentials

Polymarket Perps credentials (including the live trading private key) and the SDK's separate CLOB API credentials (key, secret, and passphrase) are stored only in IndexedDB, encrypted with AES-GCM under a non-extractable WebCrypto key scoped to this browser origin and app environment. Credential records are keyed by lowercased signer and Perps account. Never put credentials in localStorage, logs, analytics, URLs, or server requests. Legacy plaintext Perps records are migrated to encrypted IndexedDB and removed after successful migration. Closing a Perps session or its WebSocket does not revoke credentials; explicit Privy logout or wallet/account change clears both credential types, while Perps expiry or confirmed Perps authorization failure clears only the matching Perps session record.

### The funding signer

`/api/funding/sign` returns Polymarket builder headers for one relayer request at a time. It is the most sensitive route in the app and is constrained to:

- requests from a wallet that has signed in (SIWE, HttpOnly SameSite=Strict cookie, 12 hours);
- relayer reads for that wallet and `WALLET-CREATE` / `WALLET` submissions where the signer is that wallet and the target is the Deposit Wallet factory;
- inside wallet batches: token approvals, pUSD transfers and the Perps deposit, with no native value and at most eight calls;
- 40 requests per minute per wallet.

Everything else is refused. The rules live in `apps/web/src/lib/server/funding/policy.ts` and are covered by tests; changes to that file need a second reviewer.

### Other server routes

- State-changing routes require a same-origin request and a valid session.
- Rewards and sync are disabled unless their database and secret are configured.
- `/api/ops/status` exposes only the operator pause switches.
- Rate limits on the funding signer and sync are shared across server instances through Redis when configured.
- Every response carries HSTS, `X-Frame-Options: DENY`, a CSP that forbids framing, plugins and `<base>` changes, `nosniff`, a strict referrer policy and a permissions policy. A full script and connect allow-list is planned once production shows every origin in use.

## Rules for contributors

- Never commit secrets. `.env*` files are gitignored except `.env.example`.
- Never expose a credential through a `NEXT_PUBLIC_` variable or an API response.
- Keep privileged operations on the server, behind authentication and an explicit allow-list.
- Treat Polymarket mainnet as production: real-value tests only with an approved test wallet and amount.
- Use separate builder credentials for development and production, and rotate them as described in `docs/RUNBOOK.md`.

## Known dependency advisories

`npm audit` runs in CI and fails on critical advisories. High advisories that remain, with the reason they are accepted for now:

| Package | Path | Assessment |
|---|---|---|
| `postcss` (bundled by Next.js) | build tooling | Affects processing of untrusted CSS; PerpsX only builds its own stylesheets. Resolved by the next Next.js patch upgrade. |
| `ws` | `@privy-io/react-auth` → wallet SDKs | Node WebSocket server issues; not used in the browser bundle. Resolved by the Privy 3.x upgrade, which is a breaking change scheduled separately. |
