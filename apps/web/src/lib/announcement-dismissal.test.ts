import { describe, expect, it } from 'vitest';
import { isAnnouncementDismissed, rememberAnnouncementDismissal } from './announcement-dismissal';

describe('announcement dismissal', () => {
  it('persists dismissal per announcement without hiding the next announcement', () => {
    const values = new Map<string, string>();
    const storage = { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => { values.set(k, v); } };
    expect(isAnnouncementDismissed(storage, 17)).toBe(false);
    expect(rememberAnnouncementDismissal(storage, 17)).toBe(true);
    expect(isAnnouncementDismissed(storage, 17)).toBe(true);
    expect(isAnnouncementDismissed(storage, 18)).toBe(false);
  });

  it('fails open if browser storage is blocked', () => {
    expect(isAnnouncementDismissed({ getItem: () => { throw new Error('blocked'); } }, 17)).toBe(false);
    expect(rememberAnnouncementDismissal({ setItem: () => { throw new Error('blocked'); } }, 17)).toBe(false);
  });
});
