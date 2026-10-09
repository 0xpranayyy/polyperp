/** Documentation categories, in sidebar order. Client-safe (no fs). */
export const DOC_CATEGORIES = [
  { id: 'getting-started', title: 'Getting started', blurb: 'Connect, fund and place your first order.', icon: 'rocket', accent: '#C9FF33' },
  { id: 'trading', title: 'Trading', blurb: 'Orders, leverage, margin, funding and fees.', icon: 'candles', accent: '#00e676' },
  { id: 'account', title: 'Account & funds', blurb: 'Wallets, sessions, deposits and withdrawals.', icon: 'wallet', accent: '#7cc4ff' },
  { id: 'rewards', title: 'Rewards', blurb: 'Points, tiers, quests and referrals.', icon: 'trophy', accent: '#ffd54f' },
  { id: 'reference', title: 'Reference', blurb: 'Shortcuts, troubleshooting, privacy and glossary.', icon: 'book', accent: '#b39dff' },
] as const;

export type DocCategoryId = (typeof DOC_CATEGORIES)[number]['id'];

export interface DocMeta {
  slug: string;
  title: string;
  description: string;
  category: DocCategoryId;
  order: number;
  /** h2/h3 headings, for the on-page outline and search. */
  headings: { id: string; text: string; depth: 2 | 3 }[];
  readingMinutes: number;
}
