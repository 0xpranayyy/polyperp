# Home v3 engineering handoff

The Claude HTML is a visual reference. This feature recreates it in React and scoped CSS; it does not embed `support.js`, load a runtime CDN, or generate market prices/history.

## Activation

- `NEXT_PUBLIC_HOME_V3=true`: opt in to Home v3 at `/`. Absent/false retains the existing homepage and shared footer.
- `NEXT_PUBLIC_HOME_FEES_CLAIM=true`: separately enables the comparative fee claim. Leave absent/false until product/legal verifies the claim.
- Both flags are build-time public flags. Rebuild/redeploy to activate or roll back. Production activation is managed separately from the default-off source flags.
- No migration, new package, wallet authorization, or trading change is required.

## Data and integration

`use-home-feed.ts` reads the existing market store and feed status. It buffers actual observed BTC snapshots, retains at most 180 observations and renders at most once per second. No synthetic seed or random ticks. A chart starts only once two observations exist. Repeated equal prices are retained only when a new store market object was observed. Visibility pauses rendering; effects and listeners are cleaned up.

Market previews use the existing `api.getCandles(id, '1h')` read once when each visible row approaches the viewport. Mobile hides these charts. Only available recent venue candles are drawn; failures show unavailable. Venue volume/open-interest totals are withheld when incomplete. Quotes retain venue precision, including assets priced below one cent. Missing session-open or funding-time data renders unavailable rather than an adapter zero fallback. The hero uses actual market maintenance, leverage limits, funding rate and next funding timestamp. The $1,000 long is explicitly an illustration, never an account balance or order.

Outside this folder, `app/page.tsx` selects the opt-in page and matching FAQ schema. `components/site-chrome.tsx` suppresses the existing footer only on `/` with the feature enabled, preventing duplicate footers. The shared nav and footer components themselves are unchanged, as are other routes. The original homepage return path is retained. Fonts are self-hosted in `public/fonts/home-v3` with their OFL licenses.

## Deliberate differences from the reference

- Reuses the shared nav, command palette and their existing mobile menu instead of introducing another nav.
- Prices, totals, counts, leverage and funding are real. Only observed price changes trigger the quote flash. No seeded chart, assumed eight-hour interval or hardcoded maintenance rate. Chart initially collects observations; a liquidation estimate outside the observed price range is pinned to the plot edge (described to assistive technology).
- Market initials are used as decorative identity tiles. Every row links to its actual terminal market ID. The market count and directory CTA derive from available markets.
- Fee copy describes applicable venue and builder fees; no unsupported zero-fee promise. Comparative fee cell remains separately gated. Footer links to status instead of asserting operational health.
- Order-sizing and risk panels are read-only illustrations calculated from BTC metadata. They are not account positions, actionable order tickets, or real alerts. Keyboard highlights do not intercept browser/global command shortcuts; Cmd-K remains the shared palette. Shortcut descriptions follow the current terminal.
- Mobile/tablet below 900px and reduced-motion mode show all three tour steps/cards in reading order, without sticky scrolling. Mobile custody nodes stack. FAQ opens the first question initially and allows one open item.
- Custody connectors and onboarding mini-previews are schematic illustrations, with no fake wallet balances or actionable account controls. The background follows the reference’s nine lime/teal glow fields, edge grid, hero dots, beam and text scrim. Desktop adds three drifting filter-free glow layers, a floor grid, light lines and subtle grain; below900px the fixed atmosphere, extra aurora and grain are hidden while the static colour field is retained. Reduced motion stops decorative movement. No new global styles, dependencies, API client, socket, shared trading component or authentication flow.

## Verification and release

Local evidence and remaining release checks are recorded in the ignored shared PROJECT_STATUS/WORKLOG. Run web typecheck, lint, tests and an optimized build with each flag state. Check 320/360/390/430/768/1024/1440px, native range, category controls, FAQ, keyboard behavior, feed failures, reduced motion and real candle availability. Existing global providers may issue their normal activity/auth requests; this feature only reads public market data.

Before activation: hosted Preview visual acceptance, mobile Lighthouse comparison against flag-off, a real-phone check and deployment engineering review. Do not interpret local browser emulation as hosted-preview or signed-in trading certification. The owner subsequently authorized direct Production deployment. The 85 performance target remains outstanding; do not claim it has passed.

### Local verification recorded for this release

- Shared 96 + web 579 + backup 6 tests passed (681 total). Repository typecheck, web lint and optimized flag-on/flag-off builds passed.
- Production-mode browser checks passed 320/360/390/430/768/1024/1440px, clipping, slider, filters, single-open FAQ, reduced motion and no page errors. Final safe-area spacing preserves the shell inset; physical-phone acceptance is pending.
- Local mobile Lighthouse before the final data-format/safe-area refinements: performance 73, accessibility 100, CLS 0.001. Flag-off baseline: 61 / 100 / 0.145. The performance85 target and hosted-preview/phone acceptance are not certified.
- Existing shared local activity/announcements endpoints return503 without a database; no new feature write requests were introduced.

### Background fidelity correction

The initial implementation incorrectly reduced the handoff’s nine-colour field to four muted gradients, then replaced those with two faint fields on mobile. The correction restores the original colour values, positions and fade stops, plus the missing decorative grid/dot/light layers. Only decoration and layering change; market data, demo calculations, navigation and trading behavior remain unchanged. Lightweight static desktop/390px browser previews, CSS parsing, isolated background JSX rendering and targeted ESLint passed. No local Next build or full test rerun was started for this visual correction.
