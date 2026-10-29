import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_TERMINAL_LAYOUT, fitTerminalWidths, loadTerminalLayout, moveTerminalPanel, normalizeTerminalLayout, saveTerminalLayout } from './terminal-layout';

afterEach(() => vi.unstubAllGlobals());

describe('terminal layout', () => {
  it('uses a chart-forward default with every docked panel', () => {
    expect(DEFAULT_TERMINAL_LAYOUT.order).toEqual(['watchlist', 'chart', 'market', 'ticket', 'activity']);
    expect(DEFAULT_TERMINAL_LAYOUT.workspaceHeight).toBeGreaterThanOrEqual(480);
  });

  it('restores valid order and clamps dimensions to safe bounds', () => {
    const restored = normalizeTerminalLayout({
      version: 1,
      order: ['market', 'watchlist', 'chart', 'activity', 'ticket'],
      widths: { watchlist: 999, market: 999, ticket: 100 },
      workspaceHeight: 1200,
      activityHeight: 100,
    });
    expect(restored.order).toEqual(['market', 'watchlist', 'chart', 'ticket', 'activity']);
    expect(restored.widths).toEqual({ watchlist: 260, market: 440, ticket: 300 });
    expect(restored.workspaceHeight).toBe(840);
    expect(restored.activityHeight).toBe(220);
  });

  it('falls back to defaults for outdated or incomplete layouts', () => {
    expect(normalizeTerminalLayout({ version: 2, order: [] })).toEqual(DEFAULT_TERMINAL_LAYOUT);
    expect(normalizeTerminalLayout({ version: 1, order: ['chart', 'chart'] })).toEqual(DEFAULT_TERMINAL_LAYOUT);
  });

  it('saves and restores a valid layout in browser-local storage', () => {
    const storage = new Map<string, string>();
    vi.stubGlobal('window', { localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    } });
    const layout = { ...DEFAULT_TERMINAL_LAYOUT, order: ['ticket', 'watchlist', 'chart', 'market', 'activity'] as const };
    saveTerminalLayout(layout);
    expect(loadTerminalLayout().order).toEqual(['watchlist', 'chart', 'market', 'ticket', 'activity']);
  });

  it('reorders left workspace panels while keeping ticket and activity pinned', () => {
    const moved = moveTerminalPanel(DEFAULT_TERMINAL_LAYOUT.order, 'ticket', 0);
    expect(moved).toEqual(DEFAULT_TERMINAL_LAYOUT.order);
    const chartMovedRight = moveTerminalPanel(DEFAULT_TERMINAL_LAYOUT.order, 'chart', 2);
    expect(chartMovedRight).toEqual(['watchlist', 'market', 'chart', 'ticket', 'activity']);
    const marketMovedLeft = moveTerminalPanel(DEFAULT_TERMINAL_LAYOUT.order, 'market', 0);
    expect(marketMovedLeft).toEqual(['market', 'watchlist', 'chart', 'ticket', 'activity']);
    expect([...chartMovedRight].sort()).toEqual([...DEFAULT_TERMINAL_LAYOUT.order].sort());
  });

  it('migrates legacy layouts with movable ticket/activity to pinned positions', () => {
    const restored = normalizeTerminalLayout({
      ...DEFAULT_TERMINAL_LAYOUT,
      order: ['ticket', 'market', 'activity', 'chart', 'watchlist'],
    });
    expect(restored.order).toEqual(['market', 'chart', 'watchlist', 'ticket', 'activity']);
  });

  it('fits preferred widths to the grid while respecting panel minimums', () => {
    const fitted = fitTerminalWidths({ watchlist: 260, market: 440, ticket: 480 }, 800);
    expect(fitted.watchlist + fitted.market + fitted.ticket).toBeLessThanOrEqual(800);
    expect(fitted).toEqual({ watchlist: 165, market: 282, ticket: 351 });
    expect(fitTerminalWidths({ watchlist: 260, market: 440, ticket: 480 }, 500)).toEqual({ watchlist: 128, market: 220, ticket: 300 });
  });

  it('restores mobile chart height within safe limits', () => {
    expect(normalizeTerminalLayout({ ...DEFAULT_TERMINAL_LAYOUT, mobileChartHeight: 900 }).mobileChartHeight).toBe(600);
    expect(normalizeTerminalLayout({ ...DEFAULT_TERMINAL_LAYOUT, mobileChartHeight: 180 }).mobileChartHeight).toBe(260);
  });
});
