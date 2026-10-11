---
title: Wallet & sessions
description: How your wallet, Polymarket account and trading session relate, and how to stay safe.
category: account
order: 1
---

## Three pieces

| Piece | What it is | Who holds it |
| --- | --- | --- |
| **Wallet** | Your signer. Proves ownership; signs the session. | You (or Privy for an embedded wallet). |
| **Polymarket account** | The account that holds your Perps collateral and positions. PerpsX trades as this account. | Polymarket. |
| **Trading session** | A delegated, expiring credential that can place and cancel orders. | Stored in this browser. |

## Session lifetime

- A session lasts **24 hours**, so one left on a browser you no longer use ends on its own within a day.
- While PerpsX is open, it renews the session in its final hour with one signature.
- Polymarket limits how many sessions a wallet can hold. **Settings → Privacy → Trading sessions** lists them and signs out the ones you no longer use.
- If it expires, the terminal asks you to open a new one. Positions are not affected.

## Keeping it safe

> [!IMPORTANT]
> Session credentials are stored in your browser so the terminal can trade without constant pop-ups. On a shared or public computer, use **Settings → Privacy → Clear PerpsX data** when you finish. That signs you out and revokes the session at Polymarket when a session is open.

- PerpsX never asks for your seed phrase or private key.
- Disconnecting from the account menu signs you out of PerpsX.
