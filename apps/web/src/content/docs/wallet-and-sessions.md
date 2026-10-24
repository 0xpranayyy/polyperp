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

- A session lasts **7 days**.
- In the final hour PerpsX offers a **Renew** action. Renewal is user-initiated and needs one signature; signing in does not trigger it while the key is still valid.
- If it expires, the terminal asks you to open a new one. Positions are not affected.

## Keeping it safe

> [!IMPORTANT]
> Session credentials are stored in your browser so the terminal can trade without constant pop-ups. Signing out of PerpsX keeps the key on this device for reuse until it expires (up to 7 days); sign-out alone does not revoke it at Polymarket. On a shared device, use **Settings → Privacy → Trading sessions → Revoke this browser** before leaving. That revokes the key and signs you out.

- PerpsX never asks for your seed phrase or private key.
- Disconnecting from the account menu signs you out of PerpsX but keeps the current browser's key until it expires. Revoke it first on a shared device.
- Clearing browser data while signed in attempts to revoke the open session. If you have already signed out or the browser session cannot reach Polymarket, clearing local storage cannot revoke the remote key; it remains valid until expiry.
