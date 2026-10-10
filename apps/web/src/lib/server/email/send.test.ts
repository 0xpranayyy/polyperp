import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EMAIL_TEMPLATES } from '@/emails';

vi.mock('server-only', () => ({}));
const { EmailError, renderEmail, sendEmail } = await import('./send');

describe('email templates', () => {
  for (const [id, t] of Object.entries(EMAIL_TEMPLATES)) {
    it(`${id} renders HTML and a plain-text version`, async () => {
      const { html, text } = await renderEmail(createElement(t.component as never, t.sample as never));
      expect(html).toContain('<!DOCTYPE html');
      expect(html).not.toMatch(/undefined|NaN|\[object Object\]/);
      expect(text.length).toBeGreaterThan(80);
      expect(text).toContain('is investment advice');
      if (t.kind === 'marketing') expect(html).toContain('Unsubscribe');
    });
  }
});

describe('sendEmail', () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
  const react = createElement(EMAIL_TEMPLATES.welcome.component, EMAIL_TEMPLATES.welcome.sample);

  it('refuses without configuration and refuses marketing without unsubscribe', async () => {
    await expect(sendEmail({ to: 'a@b.co', subject: 's', react, kind: 'transactional' })).rejects.toBeInstanceOf(EmailError);
    vi.stubEnv('RESEND_API_KEY', 're_x');
    vi.stubEnv('EMAIL_FROM', 'PerpsX <hi@example.com>');
    await expect(sendEmail({ to: 'a@b.co', subject: 's', react, kind: 'marketing' })).rejects.toThrow(/unsubscribe/);
  });

  it('posts html, text and the unsubscribe header to Resend', async () => {
    vi.stubEnv('RESEND_API_KEY', 're_x');
    vi.stubEnv('EMAIL_FROM', 'PerpsX <hi@example.com>');
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: 'email_1' })));
    vi.stubGlobal('fetch', fetchMock);
    const r = await sendEmail({ to: 'a@b.co', subject: 'Hi', react, kind: 'marketing', unsubscribeUrl: 'https://x/u', tag: 'weekly summary' });
    expect(r.id).toBe('email_1');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.resend.com/emails');
    const body = JSON.parse(String(init.body));
    expect(body.headers['List-Unsubscribe']).toBe('<https://x/u>');
    expect(body.tags).toEqual([{ name: 'type', value: 'weekly_summary' }]);
    expect(body.text).toContain('Fund your account');
  });
});
