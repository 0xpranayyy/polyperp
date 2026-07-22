# Security Policy

## Supported surfaces

| Component | Support |
|---|---|
| `apps/web` (PerpsX mainnet UI) | Actively maintained |
| `apps/api` (local CLOB) | Development / research only — not a production venue |
| `contracts/` (Foundry) | Experimental local settlement helpers |

## Reporting a vulnerability

Please report security issues **privately** to the repository owner (`0xPranayy`).

Include:

1. Description and impact
2. Steps to reproduce
3. Affected commit / environment (mainnet UI vs local API)
4. Any proof-of-concept (non-destructive preferred)

Do **not** open a public GitHub issue for undisclosed vulnerabilities.

## Hard requirements for contributors

- Never commit secrets (`.env`, `.env.local`, private keys, relayer API keys)
- Never expose relayer credentials via `NEXT_PUBLIC_*`
- Prefer server-side signing / status endpoints for privileged operations
- Treat Polymarket mainnet as production: no destructive smoke tests against user funds

## Known trust boundaries

- **Wallet keys** — held by the user / Privy; never by PerpsX servers in the default architecture
- **Perps session credentials** — browser `localStorage`, scoped to wallet, expiry-enforced
- **Polymarket APIs** — third-party; availability and correctness are outside PerpsX control
- **Relayer** — optional gasless path; keys must remain server-only

## Disclosure timeline

We aim to acknowledge reports within **72 hours** and provide a remediation plan within **14 days** for confirmed high-severity issues, subject to complexity and third-party dependencies.
