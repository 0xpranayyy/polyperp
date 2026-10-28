import { describe, expect, it } from 'vitest';
import { filterByMarket } from './market-scope';

describe('filterByMarket', () => {
  const accountPositions = [
    { id: 'btc', marketId: 'BTC-USD' },
    { id: 'eth', marketId: 'ETH-USD' },
  ];

  it('keeps every account record in the default all-markets scope', () => {
    expect(filterByMarket(accountPositions)).toEqual(accountPositions);
  });

  it('filters only when an explicit market is selected', () => {
    expect(filterByMarket(accountPositions, 'ETH-USD')).toEqual([accountPositions[1]]);
  });

  it('returns an empty list for a selected market with no account records', () => {
    expect(filterByMarket(accountPositions, 'NEAR-USD')).toEqual([]);
  });
});
