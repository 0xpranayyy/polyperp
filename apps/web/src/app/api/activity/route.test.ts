import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from './route';

describe('activity ingestion availability', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('does not acknowledge telemetry when the activity database is missing', async () => {
    vi.stubEnv('DATABASE_URL', '');
    const request = new NextRequest('http://localhost/api/activity', { method: 'POST' });

    const response = await POST(request);

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: 'activity_storage_unavailable' });
  });
});
