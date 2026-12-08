/**
 * The kill switch.
 *
 * A file, not a variable, for two reasons: every write tool re-reads it so a
 * halt applies to a call already in flight behind an await, and the owner can
 * stop the agent from another terminal (`echo '{"halted":true}' > …/halt.json`)
 * without finding and killing the process.
 */
import { readFileSync } from 'node:fs';
import { HALT_FILE, homeFile } from './paths.js';
import { writeJsonFile } from './fs-util.js';

export type HaltState = {
  halted: boolean;
  reason: string | null;
  /** When the flag was last set, ISO. */
  at: string | null;
};

export const NOT_HALTED: HaltState = { halted: false, reason: null, at: null };

export function readHalt(): HaltState {
  try {
    const raw = JSON.parse(readFileSync(homeFile(HALT_FILE), 'utf8')) as Partial<HaltState>;
    return {
      halted: raw.halted === true,
      reason: typeof raw.reason === 'string' ? raw.reason : null,
      at: typeof raw.at === 'string' ? raw.at : null,
    };
  } catch {
    // No file, or an unreadable one, means nothing has halted trading. A halt is
    // always an explicit, written fact.
    return NOT_HALTED;
  }
}

export function setHalt(halted: boolean, reason?: string): HaltState {
  const state: HaltState = {
    halted,
    reason: reason?.trim() ? reason.trim() : null,
    at: new Date().toISOString(),
  };
  writeJsonFile(homeFile(HALT_FILE), state);
  return state;
}
