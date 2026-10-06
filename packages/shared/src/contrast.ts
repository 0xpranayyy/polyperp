/**
 * WCAG 2.1 relative luminance and contrast ratio.
 *
 * Used by the design-token contrast test so a token change that pushes text
 * below AA fails CI instead of shipping. Contrast regressions are invisible in
 * review — nobody eyeballs a hex diff and notices it dropped to 3.9:1.
 */

/** WCAG AA minimum for body text. */
export const AA_NORMAL = 4.5;
/** WCAG AA minimum for text >=18.66px bold or >=24px regular. */
export const AA_LARGE = 3;

export function parseHex(hex: string): [number, number, number] {
  const h = hex.trim().replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) {
    throw new Error(`Not a 6-digit hex colour: ${hex}`);
  }
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as [number, number, number];
}

/** WCAG relative luminance. */
export function luminance(hex: string): number {
  const [r, g, b] = parseHex(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Contrast ratio between two opaque colours, 1..21. */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * Extract `--color-*: #hex` declarations from the `@theme` block of a
 * Tailwind v4 stylesheet. Reads the real stylesheet rather than a duplicated
 * list, so the test cannot drift from the tokens actually shipped.
 */
export function parseThemeColors(css: string): Record<string, string> {
  const start = css.indexOf('@theme');
  if (start === -1) throw new Error('No @theme block found');

  // Walk braces to find the block's extent.
  const open = css.indexOf('{', start);
  let depth = 0;
  let end = open;
  for (let i = open; i < css.length; i++) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}') {
      depth--;
      if (depth === 0) { end = i; break; }
    }
  }

  const block = css.slice(open, end);
  const out: Record<string, string> = {};
  for (const m of block.matchAll(/--color-([a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{3,8})\s*;/g)) {
    // Skip 8-digit hex (tokens like --color-green-dim carry alpha and are
    // decorative fills, not text colours).
    if (m[2].length === 9) continue;
    out[m[1]] = m[2];
  }
  return out;
}
