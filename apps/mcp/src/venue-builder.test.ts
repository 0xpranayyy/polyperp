import { afterEach, expect, it, vi } from 'vitest';
import { preflight } from './order-engine.js';
import { Venue } from './venue.js';
import { BuilderFeeSource } from './builder.js';
import { assertBuilderAttribution } from './risk.js';

const builderAddress = '0xa36adfc1075cf8b22093135ee93b57f6e4d24b61';
const settings = { builderAddress, feeRate: '0.0003', required: true };

function setup(rate = settings.feeRate) {
  const venue = new Venue();
  const session = {
    builderAttribution: { builderAddress, feeRate: rate },
    close: vi.fn(async () => {}),
    fetchBuilderApprovals: vi.fn(async () => [{ builder: builderAddress, maxFeeRate: '0.001' }]),
  };
  vi.spyOn(BuilderFeeSource.prototype, 'read').mockResolvedValue({ settings, required: true, reason: null });
  const open = vi.fn(async () => session);
  Object.assign(venue, { secureClient: { openPerpsSession: open } });
  const start = () => venue['openAttributedSession']({ perps: {} } as Parameters<typeof venue['openAttributedSession']>[0], 'trader');
  return { venue, session, start };
}

afterEach(() => vi.restoreAllMocks());

it('accepts verified closes and rejects a revoked grant before closing', async () => {
  const { venue, session, start } = setup();
  await start();
  expect(() => assertBuilderAttribution(venue.builderState(), { reduceOnly: true })).not.toThrow();
  Object.assign(venue, { session });
  vi.spyOn(venue, 'authed').mockResolvedValue(session as unknown as Awaited<ReturnType<Venue['authed']>>);
  session.fetchBuilderApprovals.mockResolvedValue([]);
  const refreshed = await venue.refreshBuilderPolicy({ force: true });
  expect(() => assertBuilderAttribution(refreshed, { reduceOnly: true })).toThrow(/not approved/);
});

it('rejects a resolved rate above the displayed fee even if approval covers it', async () => {
  const { venue, start } = setup('0.001');
  await start();
  expect(venue.builderState().sessionTaggedBuilder).toBeNull();
});

it('rejects a stale tag when the approved fee cannot be checked', async () => {
  const { venue, session, start } = setup();
  session.fetchBuilderApprovals.mockRejectedValue(new Error('offline'));
  await start();
  expect(venue.builderState().approved).toBeNull();
  expect(() => assertBuilderAttribution(venue.builderState(), { reduceOnly: true })).toThrow(/could not be verified/);
});

it.each(['buy', 'sell'] as const)('previews an attributed reduce-only %s without adding margin', async side => {
  const { venue, start } = setup();
  await start();
  const state = venue.builderState();
  const ctx = { venue: {
    market: () => ({ id: '6', symbol: 'BTC-USD', markPrice: 50000, quantityDecimals: 5, priceDecimals: 1, minOrderSize: 0.0001 }),
    refreshBuilderPolicy: () => state, builderState: () => state,
    wallet: () => ({ availableBalance: 100 }), openOrders: () => [], bookOrNull: () => null,
    positions: () => [{ marketId: '6', side: side === 'sell' ? 'long' : 'short', size: 0.004, markPrice: 50000 }],
    dailyPnl: () => ({ netUsd: -200 }), public: () => ({ fetchPerpsFees: async () => [] }),
  } } as unknown as Parameters<typeof preflight>[0];
  const config = { maxLeverage: 10, maxNotionalPerOrder: 500, dailyLossLimit: 100 } as Parameters<typeof preflight>[1];
  const { preview } = await preflight(ctx, config, {
    marketId: '6', side, type: 'limit', price: 50000, size: 0.002, leverage: 2, marginMode: 'cross', reduceOnly: true,
  });
  expect(preview).toMatchObject({ reduceOnly: true, initialMarginUsd: 0, attributedBuilder: builderAddress,
    builderFeeRate: 0.0003, builderFeeUsd: 0.03 });
});
