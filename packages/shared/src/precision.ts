/**
 * Order price/quantity precision, per Polymarket Perps.
 *
 * The exchange applies TWO independent limits to each of price and quantity,
 * and rejects an order that violates either:
 *
 *   - decimal places  > instrument `price_decimals` / `quantity_decimals`
 *       → `price exceeds allowed decimal places`
 *       → `quantity exceeds allowed decimal places`
 *   - significant figures > 5
 *       → `price exceeds allowed significant figures`
 *       → `quantity exceeds allowed significant figures`
 *
 * The significant-figure limit is the one that bites in practice and is easy to
 * miss: `97500.12` is valid under `price_decimals: 2` and still rejected,
 * because it carries 7 significant figures.
 *
 * Docs: /perps/errors#order-placement-errors
 */

export const MAX_SIGNIFICANT_FIGURES = 5;

export type RoundingDirection = 'down' | 'up' | 'nearest';

/**
 * Significant figures in a finite number's decimal representation: leading
 * zeros never count, and trailing zeros are dropped so the count is the
 * strictest (safest) reading of the rule.
 */
export function significantFigures(value: number): number {
  if (!Number.isFinite(value) || value === 0) return 0;
  // toExponential's mantissa is exactly the significant digits.
  const [mantissa] = Math.abs(value).toExponential(15).split('e');
  const digits = mantissa.replace('.', '').replace(/0+$/, '');
  return digits.length || 1;
}

/**
 * Decimal places in the shortest round-trip representation.
 *
 * Deliberately not `toFixed(n)`: binary floats have no exact decimal form, so
 * `(0.001234).toFixed(20)` is `"0.00123399999999999999"` and would be read as
 * 20 decimal places. `String(v)` gives the shortest string that round-trips,
 * which is the decimal the user actually meant.
 */
export function decimalPlaces(value: number): number {
  if (!Number.isFinite(value) || value === 0) return 0;
  const s = String(Math.abs(value));

  const e = s.indexOf('e');
  if (e !== -1) {
    const mantissa = s.slice(0, e);
    const exponent = Number(s.slice(e + 1));
    const dot = mantissa.indexOf('.');
    const mantissaDecimals = dot === -1 ? 0 : mantissa.length - dot - 1;
    return Math.max(0, mantissaDecimals - exponent);
  }

  const dot = s.indexOf('.');
  return dot === -1 ? 0 : s.length - dot - 1;
}

function applyDirection(value: number, step: number, direction: RoundingDirection): number {
  if (step <= 0 || !Number.isFinite(step)) return value;
  const q = value / step;
  const rounded = direction === 'down'
    ? Math.floor(q)
    : direction === 'up'
      ? Math.ceil(q)
      : Math.round(q);
  // Re-round to kill float dust from the divide/multiply.
  return parseFloat((rounded * step).toPrecision(15));
}

/**
 * Quantise `value` so it satisfies both the decimal-place and
 * significant-figure limits.
 *
 * `direction` is plain floor/ceil toward -Infinity / +Infinity. Callers pick the
 * conservative one for their side: `down` for a buy limit and for any quantity
 * (never pay more or trade more than intended), `up` for a sell limit. Prices
 * and quantities are always positive here; the sign handling is defensive.
 */
export function quantize(
  value: number,
  decimals: number,
  direction: RoundingDirection = 'nearest',
  maxSigFigs: number = MAX_SIGNIFICANT_FIGURES,
): number {
  if (!Number.isFinite(value) || value === 0) return 0;

  const sign = value < 0 ? -1 : 1;
  const abs = Math.abs(value);
  // Work on the magnitude, so flip the direction for negatives to keep
  // floor/ceil meaning "toward -Infinity / +Infinity" on the signed value.
  const dir: RoundingDirection = sign === -1 && direction !== 'nearest'
    ? (direction === 'down' ? 'up' : 'down')
    : direction;

  // Step imposed by the decimal-place limit.
  const decimalStep = Math.pow(10, -decimals);

  // Step imposed by the significant-figure limit: with `maxSigFigs` digits, the
  // smallest representable increment of a number of this magnitude.
  const exponent = Math.floor(Math.log10(abs));
  const sigFigStep = Math.pow(10, exponent - (maxSigFigs - 1));

  // The coarser of the two constraints wins.
  const step = Math.max(decimalStep, sigFigStep);
  let out = applyDirection(abs, step, dir);

  // Rounding up can carry into a new decade (9.9999 → 10.000) and re-break the
  // sig-fig budget; one corrective pass is always sufficient.
  if (out !== 0 && significantFigures(out) > maxSigFigs) {
    const nextExponent = Math.floor(Math.log10(out));
    const nextStep = Math.max(decimalStep, Math.pow(10, nextExponent - (maxSigFigs - 1)));
    out = applyDirection(out, nextStep, dir);
  }

  return sign * out;
}

/** True when `value` would be accepted as-is for the given decimal limit. */
export function isQuantized(
  value: number,
  decimals: number,
  maxSigFigs: number = MAX_SIGNIFICANT_FIGURES,
): boolean {
  if (!Number.isFinite(value)) return false;
  if (value === 0) return true;
  return decimalPlaces(value) <= decimals && significantFigures(value) <= maxSigFigs;
}

/**
 * Wire format: a fixed-point string with no more than `decimals` places and no
 * more than 5 significant figures. Trailing zeros are kept — the exchange
 * accepts them and they make the precision explicit in logs.
 */
export function formatQuantized(
  value: number,
  decimals: number,
  direction: RoundingDirection = 'nearest',
): string {
  return quantize(value, decimals, direction).toFixed(decimals);
}
