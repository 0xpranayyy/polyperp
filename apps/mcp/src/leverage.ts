/**
 * Leverage and margin mode, confirmed rather than assumed.
 *
 * Perps leverage is account-and-instrument state set by its own command, not a
 * field on the order. Mirrors `ensureMarketLeverage` in the web app: read the
 * current config first, write only if it differs, and on an unparseable
 * acknowledgement read it back instead of treating the write as done. A
 * leverage change that cannot be confirmed must never be reported as an order
 * that reached the venue.
 */
import type { PerpsSession } from '@polymarket/client';
import { ToolError } from './errors.js';

export type LeverageTarget = { instrumentId: number; leverage: number; crossMargin: boolean };

export type LeverageOutcome = 'already_set' | 'updated' | 'updated_confirmed_by_read';

export async function ensureLeverage(session: PerpsSession, target: LeverageTarget): Promise<LeverageOutcome> {
  const matches = async () => {
    const configs = await session.fetchAccountConfig({ instrumentId: target.instrumentId });
    return configs.some(
      (config) =>
        config.instrumentId === target.instrumentId
        && config.leverage === target.leverage
        && config.cross === target.crossMargin,
    );
  };

  if (await matches()) return 'already_set';

  try {
    await session.updateLeverage(target);
    return 'updated';
  } catch (error) {
    // The write may have landed even though its reply could not be read. Read
    // the setting back up to three times before calling it unconfirmed.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (await matches()) return 'updated_confirmed_by_read';
      if (attempt < 2) await delay(250 * 2 ** attempt);
    }
    throw new ToolError(
      'venue_rejected',
      `Leverage for instrument ${target.instrumentId} could not be set to ${target.leverage}x `
        + `${target.crossMargin ? 'cross' : 'isolated'} and the venue did not confirm it `
        + `(${error instanceof Error ? error.message : String(error)}). No order was sent.`,
    );
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
