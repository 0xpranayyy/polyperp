import { describe, expect, it } from 'vitest';
import { completeFirstRun, hasCompletedFirstRun, readFirstRunStep, saveFirstRunStep } from './first-run-onboarding';

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
}

describe('first-run onboarding persistence', () => {
  it('scopes completion to the normalized wallet address', () => {
    const storage = memoryStorage();
    completeFirstRun('0x00000000000000000000000000000000000000AA', storage);

    expect(hasCompletedFirstRun('0x00000000000000000000000000000000000000aa', storage)).toBe(true);
    expect(hasCompletedFirstRun('0x00000000000000000000000000000000000000bb', storage)).toBe(false);
  });

  it('restores bounded step progress and clears it on completion', () => {
    const storage = memoryStorage();
    const address = '0x00000000000000000000000000000000000000aa';
    saveFirstRunStep(address, 3, storage);
    expect(readFirstRunStep(address, storage)).toBe(3);
    completeFirstRun(address, storage);
    expect(hasCompletedFirstRun(address, storage)).toBe(true);
    expect(readFirstRunStep(address, storage)).toBe(0);
  });

  it('rejects non-wallet identities and clamps invalid progress', () => {
    const storage = memoryStorage();
    saveFirstRunStep('not-an-address', 4, storage);
    expect(readFirstRunStep('not-an-address', storage)).toBe(0);
    saveFirstRunStep('0x00000000000000000000000000000000000000aa', 100, storage);
    expect(readFirstRunStep('0x00000000000000000000000000000000000000aa', storage)).toBe(4);
  });
});
