# Changelog

All notable changes to PerpsX are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- Polymarket Perps mainnet trading UI (markets, trade, portfolio, wallet, history)
- Privy wallet auth + Perps session open/renew with expiry enforcement
- Order entry: market/limit, TIF, post-only, reduce-only, leverage, TP/SL
- Position TP/SL, partial close, cancel-all
- Deposit/withdraw with retries and ledger status polling
- History fills/funding + CSV exports
- Liquidation distance + configurable liq warnings
- Persisted settings, feature flags, staging banner
- Local audit trail, multi-wallet profiles (Trader/Viewer)
- Browser notifications (opt-in)
- Sentry + React error boundaries
- CI: typecheck, web build, mainnet smoke
- Legal: Terms of Use, Privacy Policy
- Optional local CLOB API (`apps/api`) for development
