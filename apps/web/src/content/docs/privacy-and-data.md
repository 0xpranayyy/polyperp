---
title: Privacy & data
description: What PerpsX stores, where it lives, and how to remove it.
category: reference
order: 3
---

## In your browser

PerpsX keeps preferences, account labels, a capped local audit log, app session state, Polymarket trading-session credentials and temporary order identifiers in **browser storage**. The full list of keys is in the [Privacy Policy](/legal/privacy).

## On a server

PerpsX stores selected product activity for operations and abuse prevention, including browser-reported order and funding actions, beta access events, and Rewards/referral actions. A wallet match means the reporting browser was signed in as that wallet; it does not verify that Polymarket accepted an order or recorded a fill. Polymarket builder receipts, when available, are separate and confirm attributed fills only. PerpsX does not see trades you make outside its app. Wallet-linked activity is retained for up to 12 months, then removed after daily aggregates without wallet identifiers are retained. See the [Privacy Policy](/legal/privacy) for the recorded fields and your download and deletion controls.

## Error reports

Diagnostic error reporting is **off by default**. If you opt in under **Settings → Privacy**, scrubbed error reports are sent to Sentry. Operational activity records described above are separate from error reporting.

## Removing data

| To remove | Do this |
| --- | --- |
| Everything stored in this browser | **Settings → Privacy → Clear PerpsX data** |
| Rewards data on the server | **Settings → Privacy → Leave Rewards** |
| Error-reporting consent | Toggle it off in **Settings → Privacy** |

> [!NOTE]
> On-chain transactions such as deposits and withdrawals are public on Polygon and cannot be deleted by anyone.
