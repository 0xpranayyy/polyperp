import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { GET } from './route';

describe('branded KOL referral alias', () => {
  it('preserves the submitted case and query while redirecting to the tracked endpoint', async () => {
    const response = await GET(new NextRequest('https://perpsx.test/ref/HeyZing?invite=ABC-123'), {
      params: Promise.resolve({ code: 'HeyZing' }),
    });
    expect(response.headers.get('location')).toBe('https://perpsx.test/r/HeyZing?invite=ABC-123');
  });
});
