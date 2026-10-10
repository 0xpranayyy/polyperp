import { describe, expect, it } from 'vitest';
import { plan } from './cloud-sync';

describe('sync plan', () => {
  it('pulls newer remote keys and pushes newer local ones', () => {
    expect(plan({ drawings: 5, alerts: 10 }, { drawings: { value: {}, updatedAt: 9 }, alerts: { value: [], updatedAt: 3 } }))
      .toEqual({ pull: ['drawings'], push: ['alerts'] });
  });

  it('does nothing when both sides match or neither has data', () => {
    expect(plan({ indicators: 4 }, { indicators: { value: [], updatedAt: 4 } })).toEqual({ pull: [], push: [] });
    expect(plan({}, {})).toEqual({ pull: [], push: [] });
  });
});
