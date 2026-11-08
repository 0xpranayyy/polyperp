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
    available: true, receiptMetricsAvailable: false, metrics: null, earningsSummary: null,
    receiptUnavailableReason: 'Collector is stale.',
    ingestion: { configured: true, wsConnected: false, sequenceCaughtUp: true,
      collectorFresh: false, restCoverageComplete: false, authenticationRequired: false },
  };
});

describe('builder collector dashboard health', () => {
  it('does not show stale sequence parity as green caught-up coverage or claim zero fees', () => {
    const html = renderToStaticMarkup(createElement(BuilderAnalyticsPanel, { adminAddress: 'owner' }));
    expect(html).toContain('Unverified · collector stale or unavailable');
    expect(html).not.toContain('Caught up');
    expect(html).not.toContain('fees remain at zero');
  });

  it('gives viewers an actionable operator recovery path for rejected credentials', () => {
    Object.assign(fixture.data.ingestion as object, { configured: false, authenticationRequired: true });
    const html = renderToStaticMarkup(createElement(BuilderAnalyticsPanel, { adminAddress: 'viewer' }));
    expect(html).toContain('Authentication required');
    expect(html).toContain('Ask a team operator');
    expect(html).not.toContain('Create worker credentials');
  });

  it('shows caught-up coverage only with verified fresh reconciliation', () => {
    Object.assign(fixture.data.ingestion as object, { collectorFresh: true, restCoverageComplete: true });
    const html = renderToStaticMarkup(createElement(BuilderAnalyticsPanel, { adminAddress: 'owner' }));
    expect(html).toContain('Caught up · fresh');
  });
});
