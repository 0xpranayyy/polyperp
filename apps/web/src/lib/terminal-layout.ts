export const TERMINAL_PANELS = ['watchlist', 'chart', 'market', 'ticket', 'activity'] as const;

export type TerminalPanel = (typeof TERMINAL_PANELS)[number];

export type TerminalLayout = {
  version: 1;
  order: TerminalPanel[];
  widths: { watchlist: number; market: number; ticket: number };
  workspaceHeight: number;
  activityHeight: number;
  mobileChartHeight: number;
};

export const DEFAULT_TERMINAL_LAYOUT: TerminalLayout = {
  version: 1,
  order: [...TERMINAL_PANELS],
  widths: { watchlist: 168, market: 300, ticket: 360 },
  workspaceHeight: 560,
  activityHeight: 360,
  mobileChartHeight: 340,
};

const WIDTH_LIMITS = {
  watchlist: { min: 128, max: 260 },
  market: { min: 220, max: 440 },
  ticket: { min: 300, max: 480 },
} as const;

/** Fit user-preferred panel widths into the available desktop grid without horizontal overflow. */
export function fitTerminalWidths(
  preferred: TerminalLayout['widths'],
  availableWidth: number,
): TerminalLayout['widths'] {
  const widths = {
    watchlist: clamp(preferred.watchlist, WIDTH_LIMITS.watchlist.min, WIDTH_LIMITS.watchlist.max, DEFAULT_TERMINAL_LAYOUT.widths.watchlist),
    market: clamp(preferred.market, WIDTH_LIMITS.market.min, WIDTH_LIMITS.market.max, DEFAULT_TERMINAL_LAYOUT.widths.market),
    ticket: clamp(preferred.ticket, WIDTH_LIMITS.ticket.min, WIDTH_LIMITS.ticket.max, DEFAULT_TERMINAL_LAYOUT.widths.ticket),
  };
  const minimums = {
    watchlist: WIDTH_LIMITS.watchlist.min,
    market: WIDTH_LIMITS.market.min,
    ticket: WIDTH_LIMITS.ticket.min,
  };
  const minimumTotal = minimums.watchlist + minimums.market + minimums.ticket;
  const budget = Math.max(minimumTotal, Number.isFinite(availableWidth) ? availableWidth : minimumTotal);
  const preferredExtra = widths.watchlist - minimums.watchlist + widths.market - minimums.market + widths.ticket - minimums.ticket;
  const availableExtra = Math.max(0, budget - minimumTotal);
  if (preferredExtra <= availableExtra) return widths;
  const scale = availableExtra / preferredExtra;
  return {
    watchlist: Math.floor(minimums.watchlist + (widths.watchlist - minimums.watchlist) * scale),
    market: Math.floor(minimums.market + (widths.market - minimums.market) * scale),
    ticket: Math.floor(minimums.ticket + (widths.ticket - minimums.ticket) * scale),
  };
}

const STORAGE_KEY = 'perpsx:terminal-layout:v1';
const PANEL_SET = new Set<string>(TERMINAL_PANELS);

export function hasSavedTerminalLayout(): boolean {
  if (typeof window === 'undefined') return false;
  try { return window.localStorage.getItem(STORAGE_KEY) !== null; } catch { return false; }
}

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(min, Math.round(value)))
    : fallback;
}

export function normalizeTerminalLayout(value: unknown): TerminalLayout {
  if (!value || typeof value !== 'object') return DEFAULT_TERMINAL_LAYOUT;
  const candidate = value as Partial<TerminalLayout>;
  if (candidate.version !== 1 || !Array.isArray(candidate.order)) return DEFAULT_TERMINAL_LAYOUT;
  const order = candidate.order.filter((panel): panel is TerminalPanel => typeof panel === 'string' && PANEL_SET.has(panel));
  if (order.length !== TERMINAL_PANELS.length || new Set(order).size !== TERMINAL_PANELS.length) return DEFAULT_TERMINAL_LAYOUT;
  const widths = candidate.widths;
  return {
    version: 1,
    order,
    widths: {
      watchlist: clamp(widths?.watchlist, WIDTH_LIMITS.watchlist.min, WIDTH_LIMITS.watchlist.max, DEFAULT_TERMINAL_LAYOUT.widths.watchlist),
      market: clamp(widths?.market, WIDTH_LIMITS.market.min, WIDTH_LIMITS.market.max, DEFAULT_TERMINAL_LAYOUT.widths.market),
      ticket: clamp(widths?.ticket, 300, WIDTH_LIMITS.ticket.max, DEFAULT_TERMINAL_LAYOUT.widths.ticket),
    },
    workspaceHeight: clamp(candidate.workspaceHeight, 400, 840, DEFAULT_TERMINAL_LAYOUT.workspaceHeight),
    activityHeight: clamp(candidate.activityHeight, 220, 560, DEFAULT_TERMINAL_LAYOUT.activityHeight),
    mobileChartHeight: clamp(candidate.mobileChartHeight, 260, 600, DEFAULT_TERMINAL_LAYOUT.mobileChartHeight),
  };
}

export function moveTerminalPanel(order: TerminalPanel[], panel: TerminalPanel, targetIndex: number): TerminalPanel[] {
  const from = order.indexOf(panel);
  if (from < 0) return order;
  const next = [...order];
  next.splice(from, 1);
  const adjustedTarget = from < targetIndex ? targetIndex - 1 : targetIndex;
  next.splice(Math.min(next.length, Math.max(0, adjustedTarget)), 0, panel);
  return next;
}

export function loadTerminalLayout(): TerminalLayout {
  if (typeof window === 'undefined') return DEFAULT_TERMINAL_LAYOUT;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? normalizeTerminalLayout(JSON.parse(raw)) : DEFAULT_TERMINAL_LAYOUT;
  } catch {
    return DEFAULT_TERMINAL_LAYOUT;
  }
}

export function saveTerminalLayout(value: unknown): TerminalLayout {
  const layout = normalizeTerminalLayout(value);
  if (typeof window !== 'undefined') {
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(layout)); } catch { /* Private browsing can disable storage. */ }
  }
  return layout;
}
