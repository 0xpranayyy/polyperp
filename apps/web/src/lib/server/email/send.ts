import 'server-only';
import type { ReactElement } from 'react';
import { render } from '@react-email/render';

/**
 * Send an email through Resend's API. The API key stays on the server.
 *
 * RESEND_API_KEY  the key from resend.com/api-keys (sending access only)
 * EMAIL_FROM      a sender on a domain verified in Resend, e.g. "PerpsX <hello@perpsx.xyz>"
 * EMAIL_REPLY_TO  optional reply address
 *
 * Marketing email must carry an unsubscribe URL; it is sent as the
 * List-Unsubscribe header too, so mail apps show a one-click unsubscribe.
 */
export interface SendEmailInput {
  to: string | string[];
  subject: string;
  react: ReactElement;
  kind: 'transactional' | 'marketing';
  unsubscribeUrl?: string;
  /** Resend tag for grouping in its dashboard, e.g. "weekly-summary". */
  tag?: string;
}

export class EmailError extends Error {}

export function emailConfigured(): boolean {
  return !!process.env.RESEND_API_KEY?.trim() && !!process.env.EMAIL_FROM?.trim();
}

export async function renderEmail(react: ReactElement): Promise<{ html: string; text: string }> {
  const [html, text] = await Promise.all([render(react), render(react, { plainText: true })]);
  return { html, text };
}

export async function sendEmail(input: SendEmailInput): Promise<{ id: string }> {
  if (!emailConfigured()) throw new EmailError('Email is not configured: set RESEND_API_KEY and EMAIL_FROM.');
  if (input.kind === 'marketing' && !input.unsubscribeUrl) throw new EmailError('Marketing email needs an unsubscribe URL.');
  const { html, text } = await renderEmail(input.react);
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY!.trim()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM!.trim(),
      to: input.to,
      subject: input.subject,
      html,
      text,
      ...(process.env.EMAIL_REPLY_TO?.trim() ? { reply_to: process.env.EMAIL_REPLY_TO.trim() } : {}),
      ...(input.unsubscribeUrl ? { headers: { 'List-Unsubscribe': `<${input.unsubscribeUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } } : {}),
      ...(input.tag ? { tags: [{ name: 'type', value: input.tag.replace(/[^a-zA-Z0-9_-]/g, '_') }] } : {}),
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
  if (!res.ok || !body.id) throw new EmailError(`Resend rejected the email (${res.status})${body.message ? `: ${body.message}` : ''}`);
  return { id: body.id };
}
