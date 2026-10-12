import { timingSafeEqual } from 'node:crypto';

/** Vercel Cron sends `Authorization: Bearer $CRON_SECRET`. Nothing else may trigger a run. */
export function authorized(req: Request, secret = process.env.CRON_SECRET?.trim()): boolean {
  if (!secret || secret.length < 32) return false;
  const given = Buffer.from(req.headers.get('authorization') ?? '');
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Error text safe for logs and email: no connection strings or credentials. */
export function safeMessage(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err);
  return text.replace(/postgres(ql)?:\/\/\S+/gi, '[database url]').replace(/(key|secret|token|password)=\S+/gi, '$1=[hidden]').slice(0, 1000);
}

/** Email the operators. Never throws: a failed alert must not hide the original failure. */
export async function alert(subject: string, text: string, env: NodeJS.ProcessEnv = process.env): Promise<void> {
  const to = env.ALERT_EMAIL?.trim();
  const key = env.RESEND_API_KEY?.trim();
  const from = env.EMAIL_FROM?.trim();
  if (!to || !key || !from) {
    console.error(`[alert not sent: email not configured] ${subject}: ${text}`);
    return;
  }
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from, to: to.split(',').map((s) => s.trim()).filter(Boolean), subject: `[PerpsX backup] ${subject}`, text }),
    });
    if (!res.ok) console.error(`[alert failed ${res.status}] ${subject}`);
  } catch (e) {
    console.error(`[alert failed] ${subject}: ${safeMessage(e)}`);
  }
}
