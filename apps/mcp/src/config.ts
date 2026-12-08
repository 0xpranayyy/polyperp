/**
 * Risk limits. These are enforced by `risk.ts` on every write tool — they are
 * not advice to the model.
 *
 * There is deliberately no permissive default: with no config file the server
 * refuses every write. A missing file must not mean "unlimited".
 */
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { DEFAULT_BUILDER_STATUS_URL } from './builder.js';
import { CONFIG_FILE, homeFile } from './paths.js';
import { ToolError } from './errors.js';

const positive = (label: string) =>
  z.number({ error: `${label} must be a number` }).finite(`${label} must be finite`).positive(`${label} must be greater than 0`);

export const RiskConfigSchema = z
  .object({
    /** Largest notional (size x reference price, USD) a single order may carry. */
    maxNotionalPerOrder: positive('maxNotionalPerOrder'),
    /** Hard leverage ceiling, below or equal to whatever the instrument allows. */
    maxLeverage: positive('maxLeverage').max(200, 'maxLeverage above 200 is not accepted'),
    /** Cap on total open position notional across all markets, after this order. */
    maxOpenNotional: positive('maxOpenNotional'),
    /**
     * Net realised loss for the current UTC day, in USD, at which risk-increasing
     * orders stop. Risk limits still permit reduce-only orders; those orders
     * must also pass the PerpsX builder attribution gate before submission.
     */
    dailyLossLimit: positive('dailyLossLimit'),
    /**
     * Market symbols or ids the agent may trade. Omit or null for "any listed
     * market"; an empty array blocks every market.
     */
    allowedMarkets: z.array(z.string().min(1)).nullable().optional(),
    /** How long a place_order preview stays confirmable. 3-60s. */
    previewTtlMs: z.number().int().min(3_000).max(60_000).default(20_000),
    /**
     * Where to read the PerpsX builder-attribution policy. Point this at a
     * local dev server to test against it; it is NOT a way to switch the gate
     * off, because an unreadable status fails closed for new exposure.
     */
    builderStatusUrl: z.string().url().default(DEFAULT_BUILDER_STATUS_URL),
  })
  .strict();

export type RiskConfig = z.infer<typeof RiskConfigSchema>;

export const DEFAULT_CONFIG: RiskConfig = {
  maxNotionalPerOrder: 100,
  maxLeverage: 3,
  maxOpenNotional: 250,
  dailyLossLimit: 50,
  allowedMarkets: null,
  previewTtlMs: 20_000,
  builderStatusUrl: DEFAULT_BUILDER_STATUS_URL,
};

export function parseConfig(raw: unknown): RiskConfig {
  const parsed = RiskConfigSchema.safeParse(raw);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('; ');
    throw new ToolError('config_invalid', `Risk config at ${homeFile(CONFIG_FILE)} is invalid — ${detail}. No write tool runs until it is fixed.`);
  }
  return parsed.data;
}

/**
 * Read from disk on every call that needs it. Editing the file takes effect on
 * the next tool call, with no restart, and a file that becomes unreadable fails
 * closed rather than reusing the last good copy.
 */
export function loadConfig(): RiskConfig {
  const path = homeFile(CONFIG_FILE);
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    throw new ToolError(
      'config_missing',
      `No risk config at ${path}. Write one (see the package README) before any trading tool will run. `
        + `Required keys: maxNotionalPerOrder, maxLeverage, maxOpenNotional, dailyLossLimit.`,
    );
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new ToolError('config_invalid', `Risk config at ${path} is not valid JSON: ${(error as Error).message}`);
  }
  return parseConfig(raw);
}
