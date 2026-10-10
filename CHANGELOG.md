# Changelog

Notable changes to PerpsX. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- Polymarket wallet setup for new users: one sign-in, wallet created and funded gaslessly through an authenticated, allow-listed server signer.
- Polymarket account notifications in the header, with sounds for liquidation warnings.
- Scale (ladder) orders and TWAP orders with pause and resume.
- Chart indicators (MA, EMA, Bollinger Bands, volume, RSI, MACD), drawing tools (horizontal lines, trendlines; select, drag, delete) and seven days of history.
- Order book depth chart and price grouping.
- Take-profit and stop-loss trigger lines on the chart.
- Price alerts and fill sounds.
- Realized PnL history and funding payments with per-market totals.
- Multichain bridge deposits and withdrawals.
- Optional cross-device sync of drawings, alerts and indicators.
- Optional Rewards program (points, tiers, quests, referrals).
- Operator pause switches for trading and wallet setup, with a site-wide notice; instant through Vercel Edge Config, or through environment variables.
- Shared rate limiting through Upstash Redis for the funding signer and sync.
- Security headers on every response (HSTS, frame denial, content-type and referrer policies).
- In-app documentation.

### Changed

- Redesigned landing page, terminal, portfolio and mobile layouts.
- Accessibility: WCAG 2.1 AA contrast and ARIA fixes across all routes.
- Next.js 15.5.26 and patched dependencies.

### Removed

- Legacy builder-signing and relayer-authorization endpoints, replaced by the authenticated funding signer.

### Security

- Funding signer restricted to the signed-in wallet and an explicit operation allow-list, with rate limits.
- CI now runs lint, all tests and a production dependency audit.

## Initial release

- Polymarket Perps trading interface: markets, order entry with TP/SL, positions, portfolio, wallet and history.
- Wallet login with Privy and Perps session management.
- Local CLOB API for development.
