import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { title: 'Email preferences', robots: { index: false } };

/** Confirmation step for unsubscribe links. */
export default async function UnsubscribePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const q = await searchParams;
  const scope = q.s === 'product' ? 'product' : 'all';
  const what = scope === 'product' ? 'product news emails' : 'all PerpsX emails';
  return (
    <div className="mx-auto flex max-w-[520px] flex-col items-start px-4 py-24">
      {q.done ? (
        <>
          <h1 className="text-3xl font-semibold tracking-[-0.02em]">You&apos;re unsubscribed</h1>
          <p className="mt-3 text-sm leading-relaxed text-text-muted">We won&apos;t send you {what} any more. You can turn emails back on in Settings at any time.</p>
          <Link href="/settings" className="mt-6 text-sm text-white underline underline-offset-4">Open Settings</Link>
        </>
      ) : (
        <>
          <h1 className="text-3xl font-semibold tracking-[-0.02em]">Unsubscribe?</h1>
          <p className="mt-3 text-sm leading-relaxed text-text-muted">Stop {what} for this wallet. Alerts in the app are not affected.</p>
          <form method="post" action={`/api/email/unsubscribe?a=${encodeURIComponent(q.a ?? '')}&s=${scope}&sig=${encodeURIComponent(q.sig ?? '')}`} className="mt-6">
            <button type="submit" className="inline-flex h-11 items-center rounded-[var(--radius-control)] bg-white px-5 text-sm font-semibold text-black focus-ring">Unsubscribe</button>
          </form>
        </>
      )}
    </div>
  );
}
