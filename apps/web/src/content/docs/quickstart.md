---
title: Quickstart
description: From a fresh wallet to your first filled order in five steps.
category: getting-started
order: 2
---

This guide takes you from nothing to a first order. Budget about five minutes, plus however long a Polygon transfer takes.

## 1. Connect a wallet

Select **Connect** in the top bar. PerpsX uses Privy for wallet connection, so you can use an existing wallet or create an embedded one. Your wallet is switched to **Polygon** automatically when needed.

## 2. Open a trading session

The first time you open [The Terminal](/trade/6), PerpsX asks your wallet to sign a message that creates a **trading session**. The session lets the terminal place and cancel orders for you. On this browser, PerpsX reuses the approved session until it expires (up to 7 days), so signing out and back in should not ask for approval again.

- One signature, no transaction, no gas.
- Sessions last **7 days** and PerpsX offers to renew one in its final hour.
- Signing out of PerpsX keeps this browser's key so you can resume without another approval. On a shared device, open **Settings → Privacy → Trading sessions** and choose **Revoke this browser** to end its access at Polymarket; a future sign-in will need a new approval.
- Clearing browser data alone cannot revoke a key at Polymarket. Revoke it from **Settings → Privacy → Trading sessions** before clearing data when possible.

> [!TIP]
> The session indicator in the top bar shows whether a session is active and when it expires.

## 3. Deposit collateral

Go to **[Wallet](/wallet)** and deposit **pUSD**, the collateral Polymarket Perps uses.

- The minimum deposit is **10 pUSD**.
- You need pUSD in your Polymarket wallet first.
- Deposits are Polygon transactions, so you pay a small amount of gas.

## 4. Place an order

In the terminal:

1. Pick a market with the market switcher or press `⌘ K`.
2. Choose **Buy / Long** or **Sell / Short**.
3. Choose **Market** or **Limit** and enter a size (or press `1`–`4` for 25–100% of available margin).
4. Set leverage and margin mode, and optionally attach take-profit and stop-loss.
5. Review the summary (notional, margin, liquidation price) and submit.

## 5. Watch the result

Fills appear in the **Fills** panel and your position appears under **Positions** with its liquidation price.

> [!IMPORTANT]
> If PerpsX says an order's status is **not confirmed**, do not resubmit. Check Open Orders, Positions and Fills first. See [Troubleshooting](/docs/troubleshooting).
