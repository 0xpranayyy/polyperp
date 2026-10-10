/**
 * Shareable PnL card: what the image says, separated from drawing it so the
 * wording and numbers are testable. Numbers come from the venue (position ROE
 * and PnL, or a closed trade's realized PnL); nothing is rounded up.
 */
export type CardInput =
  | { kind: 'open'; side: 'long' | 'short'; entryPrice: number; markPrice: number; leverage: number; pnl: number; roePct: number | null }
  | { kind: 'closed'; side: 'long' | 'short'; exitPrice: number; pnl: number; timestamp: number };

export interface CardModel {
  symbol: string;
  sideLabel: string;
  headline: string;
  headlineTone: 'up' | 'down' | 'flat';
  subline: string | null;
  stats: { label: string; value: string }[];
  footer: string;
}

const signed = (v: number, digits = 2) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(digits)}`;
const money = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function cardModel(symbol: string, input: CardInput, opts: { hideAmounts: boolean; fmtPrice: (n: number) => string; link: string }): CardModel {
  const tone = input.pnl > 0 ? 'up' : input.pnl < 0 ? 'down' : 'flat';
  const sideLabel = input.side === 'long' ? 'LONG' : 'SHORT';
  if (input.kind === 'open') {
    const roe = input.roePct;
    const headline = roe != null ? `${signed(roe)}%` : opts.hideAmounts ? (tone === 'up' ? 'In profit' : tone === 'down' ? 'In loss' : 'Flat') : money(input.pnl);
    return {
      symbol,
      sideLabel: `${sideLabel} ${input.leverage}×`,
      headline,
      headlineTone: roe != null ? (roe > 0 ? 'up' : roe < 0 ? 'down' : 'flat') : tone,
      subline: opts.hideAmounts || roe == null ? null : `${money(input.pnl)} unrealized`,
      stats: [
        { label: 'Entry', value: `$${opts.fmtPrice(input.entryPrice)}` },
        { label: 'Mark', value: `$${opts.fmtPrice(input.markPrice)}` },
      ],
      footer: opts.link,
    };
  }
  return {
    symbol,
    sideLabel: `${sideLabel} closed`,
    headline: opts.hideAmounts ? (tone === 'up' ? 'Closed in profit' : tone === 'down' ? 'Closed at a loss' : 'Closed flat') : money(input.pnl),
    headlineTone: tone,
    subline: opts.hideAmounts ? null : 'Realized PnL after fees',
    stats: [
      { label: 'Exit', value: `$${opts.fmtPrice(input.exitPrice)}` },
      { label: 'Closed', value: new Date(input.timestamp).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) },
    ],
    footer: opts.link,
  };
}

export const CARD_W = 1200;
export const CARD_H = 630;

/** Draw the card onto a 1200×630 canvas (the Open Graph size X and Telegram preview well). */
export function drawCard(ctx: CanvasRenderingContext2D, m: CardModel, font: string): void {
  const W = CARD_W;
  const H = CARD_H;
  const up = '#00e676';
  const down = '#ff5252';
  const lime = '#c9ff33';
  ctx.clearRect(0, 0, W, H);
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#0b0b0b');
  bg.addColorStop(1, '#050505');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  // Soft glow in the headline colour.
  const glowColor = m.headlineTone === 'up' ? 'rgba(0,230,118,0.16)' : m.headlineTone === 'down' ? 'rgba(255,82,82,0.14)' : 'rgba(255,255,255,0.06)';
  const glow = ctx.createRadialGradient(W * 0.82, H * 0.2, 0, W * 0.82, H * 0.2, 520);
  glow.addColorStop(0, glowColor);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  // Fine grid.
  ctx.strokeStyle = 'rgba(255,255,255,0.035)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= W; x += 60) { ctx.beginPath(); ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, H); ctx.stroke(); }
  for (let y = 0; y <= H; y += 60) { ctx.beginPath(); ctx.moveTo(0, y + 0.5); ctx.lineTo(W, y + 0.5); ctx.stroke(); }

  const P = 72;
  ctx.textBaseline = 'alphabetic';
  // Brand.
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 34px ${font}`;
  ctx.fillText('Perps', P, P + 26);
  const perpsW = ctx.measureText('Perps').width;
  ctx.fillStyle = lime;
  ctx.fillText('X', P + perpsW, P + 26);
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.font = `500 20px ${font}`;
  ctx.textAlign = 'right';
  ctx.fillText('on Polymarket Perps', W - P, P + 24);
  ctx.textAlign = 'left';

  // Market and side pill.
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 52px ${font}`;
  ctx.fillText(m.symbol, P, 220);
  const symW = ctx.measureText(m.symbol).width;
  ctx.font = `700 22px ${font}`;
  const pillText = m.sideLabel;
  const pillW = ctx.measureText(pillText).width + 32;
  const pillX = P + symW + 24;
  const isLong = m.sideLabel.startsWith('LONG');
  ctx.fillStyle = isLong ? 'rgba(0,230,118,0.14)' : 'rgba(255,82,82,0.14)';
  ctx.beginPath();
  ctx.roundRect(pillX, 186, pillW, 44, 10);
  ctx.fill();
  ctx.fillStyle = isLong ? up : down;
  ctx.fillText(pillText, pillX + 16, 216);

  // Headline.
  ctx.fillStyle = m.headlineTone === 'up' ? up : m.headlineTone === 'down' ? down : '#ffffff';
  ctx.font = `800 ${m.headline.length > 12 ? 96 : 132}px ${font}`;
  ctx.fillText(m.headline, P - 4, 372);
  if (m.subline) {
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.font = `500 26px ${font}`;
    ctx.fillText(m.subline, P, 420);
  }

  // Stats.
  let x = P;
  for (const s of m.stats) {
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.font = `500 20px ${font}`;
    ctx.fillText(s.label, x, 500);
    ctx.fillStyle = '#ffffff';
    ctx.font = `600 32px ${font}`;
    ctx.fillText(s.value, x, 540);
    x += Math.max(220, ctx.measureText(s.value).width + 64);
  }

  // Footer link.
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.fillRect(0, H - 64, W, 1);
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.font = `500 22px ${font}`;
  ctx.fillText(m.footer, P, H - 24);
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.font = `400 18px ${font}`;
  ctx.fillText('Trading perpetuals carries a high risk of loss.', W - P, H - 24);
  ctx.textAlign = 'left';
}
