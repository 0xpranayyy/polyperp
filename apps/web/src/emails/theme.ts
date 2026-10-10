/** Email design tokens. Email clients need literal values, not CSS variables. */
export const color = {
  page: '#050505',
  card: '#0d0d0d',
  raised: '#141414',
  line: '#232323',
  text: '#f2f2f2',
  muted: '#a3a3a3',
  dim: '#6f6f6f',
  lime: '#c9ff33',
  ink: '#0a0a0a',
  up: '#00e676',
  down: '#ff5c5c',
  warn: '#ffb020',
};

export const font = {
  sans: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
  mono: "'SF Mono', SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace",
};

export const usd = (v: number, digits = 2) =>
  `$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
export const signedUsd = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${usd(v)}`;
export const pct = (v: number, digits = 2) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(digits)}%`;
export const price = (v: number) => `$${v.toLocaleString('en-US', { maximumFractionDigits: v >= 1000 ? 1 : v >= 1 ? 2 : 5 })}`;
