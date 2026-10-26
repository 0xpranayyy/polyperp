/**
 * Shareable PnL card: what the image says, separated from drawing it so the
 * wording and numbers are testable. Every figure comes from the venue: an open
 * position's ROE, PnL, entry and position value from one portfolio snapshot, a
 * closed trade's realized PnL, fees and pre-fill entry price from its fill.
 * Nothing is estimated or rounded up.
 */
export type CardInput =
  | {
    kind: 'open';
    side: 'long' | 'short';
    leverage: number;
    marginMode: 'cross' | 'isolated';
    entryPrice: number;
    /** Mark implied by the same snapshot as `pnl` (position value / size), so the two agree. */
    markPrice: number;
    /** Contracts, unsigned. */
    size: number;
    pnl: number;
    /** Polymarket's return on equity, in percent; null when not reported. */
    roePct: number | null;
    asOf: number;
  }
  | {
    kind: 'closed';
    side: 'long' | 'short';
    /** The position's average entry before the closing fill; null when the venue did not report it. */
    entryPrice: number | null;
    exitPrice: number;
    size: number;
    /** Realized PnL after fees. */
    pnl: number;
    timestamp: number;
    liquidated?: boolean;
  };

export interface CardModel {
  symbol: string;
  side: 'long' | 'short';
  /** Small pills after the side: leverage, margin mode, closed or liquidated. */
  tags: string[];
  headlineLabel: string;
  headline: string;
  headlineTone: 'up' | 'down' | 'flat';
  subline: string | null;
  stats: { label: string; value: string }[];
  time: string;
  /** Site host shown on the card, e.g. perpsxdex.xyz. */
  site: string;
  /** Display name or masked address; null when the trader chose not to show it. */
  trader: string | null;
  referralCode: string | null;
}

const MINUS = '−';
const signed = (v: number, digits = 2) => `${v > 0 ? '+' : v < 0 ? MINUS : ''}${Math.abs(v).toFixed(digits)}`;
const money = (v: number) => `${v > 0 ? '+' : v < 0 ? MINUS : ''}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const toneOf = (v: number): 'up' | 'down' | 'flat' => (v > 0 ? 'up' : v < 0 ? 'down' : 'flat');
const qty = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 6 });
const stamp = (t: number) => new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC', hour12: false }) + ' UTC';

/** Price move of a closed trade in the position's favour, in percent. */
export function priceMovePct(side: 'long' | 'short', entry: number, exit: number): number {
  return ((exit - entry) / entry) * 100 * (side === 'long' ? 1 : -1);
}

export interface CardOptions {
  hideAmounts: boolean;
  fmtPrice: (n: number) => string;
  site: string;
  trader: string | null;
  referralCode: string | null;
}

export function cardModel(symbol: string, input: CardInput, opts: CardOptions): CardModel {
  const base = symbol.replace(/-USD$/i, '');
  const who = { site: opts.site, trader: opts.trader, referralCode: opts.referralCode };
  const price = (n: number) => `$${opts.fmtPrice(n)}`;

  if (input.kind === 'open') {
    const roe = input.roePct;
    const stats = [
      { label: 'Entry price', value: price(input.entryPrice) },
      { label: 'Mark price', value: price(input.markPrice) },
      ...(opts.hideAmounts ? [] : [{ label: 'Size', value: `${qty(input.size)} ${base}` }]),
    ];
    return {
      symbol: base,
      side: input.side,
      tags: [`${input.leverage}×`, input.marginMode === 'cross' ? 'Cross' : 'Isolated'],
      headlineLabel: roe != null ? 'ROE' : 'Unrealized PnL',
      headline: roe != null ? `${signed(roe)}%` : opts.hideAmounts ? (input.pnl > 0 ? 'In profit' : input.pnl < 0 ? 'In loss' : 'Flat') : money(input.pnl),
      headlineTone: toneOf(roe ?? input.pnl),
      subline: opts.hideAmounts || roe == null ? null : `${money(input.pnl)} unrealized PnL`,
      stats,
      time: stamp(input.asOf),
      ...who,
    };
  }

  const move = input.entryPrice ? priceMovePct(input.side, input.entryPrice, input.exitPrice) : null;
  const tone = toneOf(input.pnl);
  const tags = [input.liquidated ? 'Liquidated' : 'Closed'];
  const stats = [
    ...(input.entryPrice ? [{ label: 'Entry price', value: price(input.entryPrice) }] : []),
    { label: 'Exit price', value: price(input.exitPrice) },
    ...(opts.hideAmounts ? [] : [{ label: 'Size', value: `${qty(input.size)} ${base}` }]),
  ];
  if (opts.hideAmounts) {
    return {
      symbol: base, side: input.side, tags,
      headlineLabel: move != null ? 'Price move' : 'Result',
      headline: move != null ? `${signed(move)}%` : tone === 'up' ? 'Closed in profit' : tone === 'down' ? 'Closed at a loss' : 'Closed flat',
      headlineTone: move != null ? toneOf(move) : tone,
      subline: null,
      stats,
      time: stamp(input.timestamp),
      ...who,
    };
  }
  return {
    symbol: base, side: input.side, tags,
    headlineLabel: 'Realized PnL',
    headline: money(input.pnl),
    headlineTone: tone,
    subline: move != null ? `${signed(move)}% price move · PnL after fees` : 'After fees',
    stats,
    time: stamp(input.timestamp),
    ...who,
  };
}

export const CARD_W = 1200;
export const CARD_H = 630;

const COLORS = { up: '#00e676', down: '#ff5252', flat: '#ffffff', lime: '#c9ff33', muted: 'rgba(255,255,255,0.56)', dim: 'rgba(255,255,255,0.38)', line: 'rgba(255,255,255,0.09)' };

function pill(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, font: string, fg: string, bg: string, border: string): number {
  ctx.font = `600 20px ${font}`;
  const w = ctx.measureText(text).width + 32;
  ctx.fillStyle = bg;
  ctx.beginPath(); ctx.roundRect(x, y, w, 40, 20); ctx.fill();
  ctx.strokeStyle = border; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.roundRect(x + 0.5, y + 0.5, w - 1, 39, 20); ctx.stroke();
  ctx.fillStyle = fg;
  ctx.fillText(text, x + 16, y + 27);
  return w;
}

function spaced(ctx: CanvasRenderingContext2D, px: number) {
  // letterSpacing is not in every canvas implementation; it is cosmetic.
  if ('letterSpacing' in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${px}px`;
}

/** Draw the card onto a 1200×630 canvas (the Open Graph size X and Telegram preview well). */
export function drawCard(ctx: CanvasRenderingContext2D, m: CardModel, font: string, mark?: CanvasImageSource | null): void {
  const W = CARD_W;
  const H = CARD_H;
  const toneColor = COLORS[m.headlineTone];
  const glowRgb = m.headlineTone === 'up' ? '0,230,118' : m.headlineTone === 'down' ? '255,82,82' : '201,255,51';
  ctx.clearRect(0, 0, W, H);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  // Background, tone-coloured glow and a faint grid that fades out from it.
  ctx.fillStyle = '#050505';
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W * 0.86, H * 0.16, 0, W * 0.86, H * 0.16, 620);
  glow.addColorStop(0, `rgba(${glowRgb},0.22)`);
  glow.addColorStop(0.4, `rgba(${glowRgb},0.06)`);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(255,255,255,0.045)';
  ctx.lineWidth = 1;
  for (let x = 48; x < W; x += 48) { ctx.beginPath(); ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, H); ctx.stroke(); }
  for (let y = 48; y < H; y += 48) { ctx.beginPath(); ctx.moveTo(0, y + 0.5); ctx.lineTo(W, y + 0.5); ctx.stroke(); }
  const vignette = ctx.createRadialGradient(W * 0.8, H * 0.2, 200, W * 0.5, H * 0.5, 900);
  vignette.addColorStop(0, 'rgba(5,5,5,0)');
  vignette.addColorStop(1, 'rgba(5,5,5,0.85)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, W, H);

  // Watermark mark on the right.
  if (mark) {
    ctx.save();
    ctx.globalAlpha = 0.07;
    ctx.drawImage(mark, W - 470, 120, 420, 420);
    ctx.restore();
  }

  // Frame.
  ctx.strokeStyle = COLORS.line;
  ctx.beginPath(); ctx.roundRect(22.5, 22.5, W - 45, H - 45, 30); ctx.stroke();

  const P = 68;
  // Brand.
  if (mark) {
    ctx.save();
    ctx.beginPath(); ctx.roundRect(P, 56, 52, 52, 14); ctx.clip();
    ctx.fillStyle = '#111214'; ctx.fillRect(P, 56, 52, 52);
    ctx.drawImage(mark, P - 20, 38, 92, 92);
    ctx.restore();
  }
  const wx = mark ? P + 68 : P;
  spaced(ctx, -1);
  ctx.font = `700 34px ${font}`;
  ctx.fillStyle = '#ffffff';
  ctx.fillText('Perps', wx, 94);
  ctx.fillStyle = COLORS.lime;
  ctx.fillText('X', wx + ctx.measureText('Perps').width, 94);
  spaced(ctx, 0);
  // Site pill, right-aligned.
  ctx.font = `500 20px ${font}`;
  const siteW = ctx.measureText(m.site).width + 54;
  const siteX = W - P - siteW;
  ctx.fillStyle = 'rgba(255,255,255,0.035)';
  ctx.beginPath(); ctx.roundRect(siteX, 62, siteW, 42, 21); ctx.fill();
  ctx.strokeStyle = COLORS.line;
  ctx.beginPath(); ctx.roundRect(siteX + 0.5, 62.5, siteW - 1, 41, 21); ctx.stroke();
  ctx.fillStyle = COLORS.lime;
  ctx.beginPath(); ctx.arc(siteX + 22, 83, 4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = COLORS.muted;
  ctx.fillText(m.site, siteX + 36, 90);

  // Market, side and tags.
  spaced(ctx, -1.2);
  ctx.font = `700 46px ${font}`;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(m.symbol, P, 194);
  let x = P + ctx.measureText(m.symbol).width + 22;
  spaced(ctx, 1.4);
  const long = m.side === 'long';
  x += pill(ctx, x, 163, long ? 'LONG' : 'SHORT', font, long ? COLORS.up : COLORS.down, long ? 'rgba(0,230,118,0.12)' : 'rgba(255,82,82,0.12)', long ? 'rgba(0,230,118,0.3)' : 'rgba(255,82,82,0.3)') + 10;
  for (const [i, tag] of m.tags.entries()) {
    const lev = i === 0 && tag.endsWith('×');
    const bad = tag === 'Liquidated';
    x += pill(ctx, x, 163, tag.toUpperCase(), font, lev ? COLORS.lime : bad ? COLORS.down : 'rgba(255,255,255,0.75)', lev ? 'rgba(201,255,51,0.08)' : 'rgba(255,255,255,0.04)', lev ? 'rgba(201,255,51,0.25)' : COLORS.line) + 10;
  }

  // Referral code, right-aligned on the market row.
  if (m.referralCode) {
    spaced(ctx, 1.6);
    ctx.font = `600 16px ${font}`;
    const label = 'JOIN WITH CODE';
    const labelW = ctx.measureText(label).width;
    spaced(ctx, 0.6);
    ctx.font = `700 22px ${font}`;
    const codeW = ctx.measureText(m.referralCode).width;
    const w = labelW + codeW + 52;
    const rx = W - P - w;
    ctx.fillStyle = 'rgba(201,255,51,0.08)';
    ctx.beginPath(); ctx.roundRect(rx, 160, w, 46, 23); ctx.fill();
    ctx.strokeStyle = 'rgba(201,255,51,0.35)';
    ctx.beginPath(); ctx.roundRect(rx + 0.5, 160.5, w - 1, 45, 23); ctx.stroke();
    spaced(ctx, 1.6);
    ctx.font = `600 16px ${font}`;
    ctx.fillStyle = 'rgba(201,255,51,0.75)';
    ctx.fillText(label, rx + 20, 189);
    spaced(ctx, 0.6);
    ctx.font = `700 22px ${font}`;
    ctx.fillStyle = COLORS.lime;
    ctx.fillText(m.referralCode, rx + 32 + labelW, 191);
  }

  // Headline.
  spaced(ctx, 1.6);
  ctx.font = `600 18px ${font}`;
  ctx.fillStyle = COLORS.dim;
  ctx.fillText(m.headlineLabel.toUpperCase(), P, 262);
  spaced(ctx, -5);
  const size = m.headline.length > 11 ? 104 : 136;
  ctx.font = `800 ${size}px ${font}`;
  ctx.save();
  ctx.shadowColor = `rgba(${glowRgb},0.35)`;
  ctx.shadowBlur = 48;
  ctx.fillStyle = toneColor;
  ctx.fillText(m.headline, P - 4, 378);
  ctx.restore();
  spaced(ctx, 0);
  if (m.subline) {
    ctx.font = `500 26px ${font}`;
    ctx.fillStyle = COLORS.muted;
    ctx.fillText(m.subline, P, 424);
  }

  // Stats strip.
  const sy = 458;
  const sh = 92;
  ctx.fillStyle = 'rgba(255,255,255,0.035)';
  ctx.beginPath(); ctx.roundRect(P, sy, W - P * 2, sh, 22); ctx.fill();
  ctx.strokeStyle = COLORS.line;
  ctx.beginPath(); ctx.roundRect(P + 0.5, sy + 0.5, W - P * 2 - 1, sh - 1, 22); ctx.stroke();
  const cols = m.stats.length;
  const colW = (W - P * 2) / cols;
  m.stats.forEach((s, i) => {
    const cx = P + i * colW + 28;
    if (i > 0) { ctx.fillStyle = COLORS.line; ctx.fillRect(P + i * colW, sy + 18, 1, sh - 36); }
    spaced(ctx, 1.2);
    ctx.font = `500 16px ${font}`;
    ctx.fillStyle = COLORS.dim;
    ctx.fillText(s.label.toUpperCase(), cx, sy + 36);
    spaced(ctx, -0.6);
    ctx.font = `600 30px ${font}`;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(s.value, cx, sy + 74);
  });
  spaced(ctx, 0);

  // Footer: who traded it, when, and the risk line.
  if (m.trader) {
    const initials = m.trader.startsWith('0x') ? m.trader.slice(2, 4).toUpperCase() : m.trader.slice(0, 2).toUpperCase();
    const avatar = ctx.createLinearGradient(P, H - 66, P + 34, H - 32);
    avatar.addColorStop(0, '#2a2f1a');
    avatar.addColorStop(1, '#14160f');
    ctx.fillStyle = avatar;
    ctx.beginPath(); ctx.arc(P + 17, H - 49, 17, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(201,255,51,0.35)';
    ctx.beginPath(); ctx.arc(P + 17, H - 49, 16.5, 0, Math.PI * 2); ctx.stroke();
    ctx.font = `700 13px ${font}`;
    ctx.fillStyle = COLORS.lime;
    ctx.textAlign = 'center';
    ctx.fillText(initials, P + 17, H - 44);
    ctx.textAlign = 'left';
    ctx.font = `600 20px ${font}`;
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillText(m.trader, P + 46, H - 42, 240);
  }
  ctx.textAlign = 'right';
  ctx.font = `400 17px ${font}`;
  ctx.fillStyle = COLORS.dim;
  ctx.fillText(`${m.time} · Polymarket Perps · Perpetuals carry a high risk of loss`, W - P, H - 42, 580);
  ctx.textAlign = 'left';
}
