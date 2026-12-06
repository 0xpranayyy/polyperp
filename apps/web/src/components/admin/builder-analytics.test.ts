import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BuilderAnalyticsPanel } from './builder-analytics';

const fixture = vi.hoisted(() => ({ data: {} as Record<string, unknown> }));
vi.mock('@tanstack/react-query', () => ({ useQuery: () => ({ data: fixture.data, error: null, isFetching: false, refetch: () => {} }) }));
vi.mock('@/hooks/use-polymarket-wallet-client', () => ({ usePolymarketWalletClient: () => ({ walletClient: null }) }));
vi.mock('@/lib/polymarket/session', () => ({ createBuilderAnalyticsCredentials: vi.fn() }));
vi.mock('@/components/ui', () => ({
  Card: ({ children }: { children: ReactNode }) => createElement('div', null, children),
  Skeleton: () => null, Tabs: () => null,
}));
vi.mock('./shared', () => ({
  Section: ({ title, children }: { title: string; children: ReactNode }) => createElement('section', null, title, children),
  timeAgo: () => '2 days ago',
}));

beforeEach(() => {
  fixture.data = {
    available: true, expectedBuilderAddress: null, receiptMetricsAvailable: false, period: '7d',
    range: { start: '2026-10-16T12:00:00.000Z', end: '2026-10-23T12:00:00.000Z' },
    generatedAt: '2026-10-23T12:00:00.000Z', coverage: 'attributed_receipts_only',
    retention: { oldestReceiptAt: null, newestReceiptAt: null, futureDatedReceiptsExcluded: 0, sourceLookbackDays: 90 },
    earningsSummaryInvalid: false,
    metrics: { receipts: 2, traders: 1, notional: '1234.567', buyNotional: '1234.567', sellNotional: '0',
      builderFeesByAsset: [{ asset: 'pUSD', amount: '0.004' }], firstReceiptAt: '2026-10-22T12:00:00.000Z', latestReceiptAt: '2026-10-23T11:00:00.000Z' },
    earningsSummary: null,
    receiptUnavailableReason: 'Collector is stale.',
    ingestion: { builderAddress: null, configured: true, wsConnected: false, lastWsMessageAt: null, lastRestSyncAt: null,
      lastDeepReconcileAt: null, asOfSequence: 40, latestReceiptSequence: 41, sequenceCaughtUp: false,
      latestReceiptAt: null, lastError: null },
  };
});

describe('builder collector dashboard health', () => {
  it('keeps saved receipt amounts visible during a stale collector gap', () => {
    const html = renderToStaticMarkup(createElement(BuilderAnalyticsPanel, { adminAddress: 'owner' }));
    expect(html).toContain('saved receipt rows for the last 7d');
    expect(html).toContain('$1,234.57');
    expect(html).toContain('Behind latest receipt');
    expect(html).not.toContain('Caught up');
    expect(html).toContain('A zero here is not proof of zero trading.');
  });

  it('gives viewers an actionable operator recovery path for rejected credentials', () => {
    Object.assign(fixture.data.ingestion as object, { configured: false,
      lastError: 'Polymarket rejected collector authentication. Renew the worker credentials in the approved secret manager.' });
    fixture.data.receiptUnavailableReason = 'Polymarket rejected collector authentication. Renew the worker credentials in the approved secret manager.';
    const html = renderToStaticMarkup(createElement(BuilderAnalyticsPanel, { adminAddress: 'viewer' }));
    expect(html).toContain('approved secret manager');
    expect(html).not.toContain('Create worker credentials');
  });

  it('shows fresh receipt coverage only when collector verification is current', () => {
    fixture.data.receiptMetricsAvailable = true;
    Object.assign(fixture.data.ingestion as object, { sequenceCaughtUp: true });
    const html = renderToStaticMarkup(createElement(BuilderAnalyticsPanel, { adminAddress: 'owner' }));
    expect(html).toContain('fresh REST sync and a caught-up sequence');
  });
});
