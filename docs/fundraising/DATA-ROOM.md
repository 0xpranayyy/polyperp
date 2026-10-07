# PerpsX — Data Room Index

One page, so nobody has to ask twice. Send this, not seven attachments.

**perpsxdex.xyz** · perpsxdex@gmail.com

---

## Start here

| Document | What it is | For |
| --- | --- | --- |
| **Pitch deck** — [link] | 14 slides | First look |
| [ONE-PAGER.md](ONE-PAGER.md) | The whole thing on one page | Email attachment, forwarding |
| [RAISE.md](RAISE.md) | Amount, instrument, use of funds, milestones, terms | Anyone considering investing |

## Diligence

| Document | What it is |
| --- | --- |
| [BUDGET.md](BUDGET.md) | 18-month spend plan, month by month, by phase |
| [DILIGENCE-FAQ.md](DILIGENCE-FAQ.md) | The hard questions answered, including the uncomfortable ones |
| [TECHNICAL-CASE-STUDY.md](TECHNICAL-CASE-STUDY.md) | The five correctness defects we found in our own code, with citations |
| [PerpsX-How-It-Works.pdf](../PerpsX-How-It-Works.pdf) | Six pages, plain language, how every part of the system works |

## The product

| | |
| --- | --- |
| **Live app** | perpsxdex.xyz — trading against Polymarket mainnet |
| **Markets** | All 88 listed: 40 crypto, 38 single stocks, 6 indices, 4 commodities |
| **Code** | Private. Access on request under NDA. |

## Verification

Everything factual in our materials is checkable without taking our word for it:

| Claim | Where to check |
| --- | --- |
| Market count, leverage, funding interval | `api.perpetuals.polymarket.com/v1/info/instruments` |
| $75,000/day maker rewards | `docs.polymarket.com/perps/liquidity-rewards` |
| Builder fee ceilings (100bps / 50bps) | `docs.polymarket.com/programs/builders/fees` |
| Verified tier limits (100 → 10,000 txn/day) | `docs.polymarket.com/programs/builders/tiers` |
| Margin formula, the basis of defect #1 | `docs.polymarket.com/perps/learn-about-trading/margin` |
| Our routed volume, once attribution is live | Polymarket's public builder leaderboard |

## Reference

Polymarket developer relations, met 7 October 2026. They committed to an
engineering support channel, a weekly volume bonus on routed flow, and
introductions to funds and incubators. [Add the contact name once you have
their permission to list them.]

---

## Still to add

Honest about the gaps rather than leaving a reader to discover them:

- [ ] **Legal entity** — see the note in `RAISE.md`. Required before a SAFE can be signed.
- [ ] **Cap table** — pre-money ownership between the two founders.
- [ ] **Demo video** — 3 minutes, unlisted. Most investors watch before they meet.
- [ ] **Volume bonus figure** — once Polymarket quantifies it.
- [ ] **Month-6 volume target** — set against the first month of real attributed volume.
