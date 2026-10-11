/** Landing page questions, also published as FAQPage structured data. */
export const FAQ: { q: string; a: string }[] = [
  {
    q: 'How do I connect?',
    a: 'Connect your wallet from the header. PerpsX opens a trading session with your Polymarket account: you sign once, and the session stays valid for 7 days. You can revoke it at any time.',
  },
  {
    q: 'Does PerpsX hold my funds?',
    a: 'No. Your pUSD collateral sits in your Polymarket Perps account, and PerpsX never sees your private key. PerpsX builds the orders; Polymarket Perps matches, margins and settles them.',
  },
  {
    q: 'What can I use as collateral?',
    a: 'pUSD. The Wallet page shows your pUSD balance in your Polymarket wallet and the minimum deposit, which is currently 10 pUSD.',
  },
  {
    q: 'Which markets can I trade?',
    a: 'Every perpetual listed on Polymarket Perps: crypto, single stocks, indices and commodities. Perpetuals trade continuously and never expire.',
  },
  {
    q: 'How is funding paid?',
    a: 'Funding moves between longs and shorts at each market’s funding interval, based on the perpetual price relative to the index. The terminal shows the current rate and a countdown to the next payment.',
  },
  {
    q: 'When am I liquidated?',
    a: 'When your equity falls below the maintenance margin your positions require. Requirements vary by market and size. The ticket shows the liquidation price before you submit, and open positions show how far the mark is from it.',
  },
  {
    q: 'What does it cost?',
    a: 'Polymarket Perps charges maker and taker fees, tiered by your trailing 30-day volume. PerpsX currently adds no fee of its own. Each fill in your history shows the fee you paid.',
  },
];
