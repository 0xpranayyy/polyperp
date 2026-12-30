import { describe, expect, it, vi } from 'vitest';

const redirect = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ redirect }));
vi.mock('./invite-client', () => ({ default: () => null }));

import InvitePage from './page';

describe('creator invite destination', () => {
  it('renders the invite for a KOL link targeting a trade', async () => {
    await InvitePage({ searchParams: Promise.resolve({ source: 'kol', next: '/trade/6' }) });
    expect(redirect).not.toHaveBeenCalled();
  });

  it('keeps the direct trade invite shortcut', async () => {
    await InvitePage({ searchParams: Promise.resolve({ next: '/trade/6' }) });
    expect(redirect).toHaveBeenCalledWith('/trade/6');
  });
});
