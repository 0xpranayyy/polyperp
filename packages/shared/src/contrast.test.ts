import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  AA_LARGE,
  AA_NORMAL,
  contrastRatio,
  luminance,
  parseThemeColors,
} from './contrast';

const GLOBALS_CSS = join(__dirname, '../../../apps/web/src/app/globals.css');

describe('contrast maths', () => {
  it('matches known WCAG reference values', () => {
    expect(contrastRatio('#ffffff', '#000000')).toBeCloseTo(21, 5);
    expect(contrastRatio('#000000', '#000000')).toBeCloseTo(1, 5);
    // Symmetric regardless of argument order.
    expect(contrastRatio('#777777', '#000000')).toBeCloseTo(
      contrastRatio('#000000', '#777777'), 10,
    );
  });

  it('computes relative luminance at the extremes', () => {
    expect(luminance('#000000')).toBe(0);
    expect(luminance('#ffffff')).toBeCloseTo(1, 5);
  });

  it('expands 3-digit hex', () => {
    expect(contrastRatio('#fff', '#000')).toBeCloseTo(21, 5);
  });
});

describe('design tokens meet WCAG AA', () => {
  const css = readFileSync(GLOBALS_CSS, 'utf8');
  const tokens = parseThemeColors(css);

  /** Backgrounds that text actually sits on. */
  const SURFACES = ['bg', 'surface', 'surface-2', 'surface-3'] as const;

  /**
   * Text tokens, with the bar each must clear. `text-ghost` is deliberately
   * exempt: it exists so that purely decorative marks (separators, gridline
   * labels) have a token that is NOT used for text.
   */
  const TEXT_TOKENS: Array<{ token: string; min: number }> = [
    { token: 'text', min: AA_NORMAL },
    { token: 'text-muted', min: AA_NORMAL },
    { token: 'text-dim', min: AA_NORMAL },
  ];

  it('parses tokens out of the real stylesheet', () => {
    expect(Object.keys(tokens).length).toBeGreaterThan(5);
    expect(tokens.bg).toBeDefined();
    expect(tokens.text).toBeDefined();
  });

  for (const { token, min } of TEXT_TOKENS) {
    for (const surface of SURFACES) {
      it(`${token} on ${surface} meets ${min}:1`, () => {
        const fg = tokens[token];
        const bg = tokens[surface];
        expect(fg, `--color-${token} is missing`).toBeDefined();
        expect(bg, `--color-${surface} is missing`).toBeDefined();

        const ratio = contrastRatio(fg, bg);
        expect(
          ratio,
          `--color-${token} (${fg}) on --color-${surface} (${bg}) is ${ratio.toFixed(2)}:1, needs ${min}:1`,
        ).toBeGreaterThanOrEqual(min);
      });
    }
  }

  // Semantic colours carry meaning (profit/loss, brand) and are read as text in
  // the orderbook and position tables, so they must clear AA too.
  for (const token of ['green', 'red', 'brand']) {
    it(`${token} is legible on every surface`, () => {
      for (const surface of SURFACES) {
        const ratio = contrastRatio(tokens[token], tokens[surface]);
        expect(
          ratio,
          `--color-${token} on --color-${surface} is ${ratio.toFixed(2)}:1`,
        ).toBeGreaterThanOrEqual(AA_NORMAL);
      }
    });
  }

  it('keeps the text ramp visually distinct after the contrast fix', () => {
    // Raising text-dim to pass AA risks collapsing it into text-muted, which
    // would destroy the three-tier hierarchy the fix is meant to preserve.
    const muted = luminance(tokens['text-muted']);
    const dim = luminance(tokens['text-dim']);
    expect(muted).toBeGreaterThan(dim);
    expect(
      contrastRatio(tokens['text-muted'], tokens['text-dim']),
      'text-muted and text-dim are too close to tell apart',
    ).toBeGreaterThan(1.15);
  });

  it('exempts text-ghost but keeps it usable as a decorative mark', () => {
    const ghost = tokens['text-ghost'];
    expect(ghost, '--color-text-ghost should exist for decorative marks').toBeDefined();
    // Not required to hit AA, but must still be perceivable against the page.
    expect(contrastRatio(ghost, tokens.bg)).toBeGreaterThanOrEqual(AA_LARGE - 1);
  });
});
