import type { Metadata } from 'next';
import { LAST_UPDATED } from '../constants';
import { LegalContents } from '../legal-contents';
export const metadata: Metadata = { title: 'Cookie & Storage Policy' };
export default function CookiePolicyPage() { return <article className="max-w-[760px] text-sm text-text-muted leading-relaxed"><p className="text-micro uppercase tracking-eyebrow text-text-dim mb-3">Legal</p><h1 className="text-3xl font-semibold text-white mb-2">Cookie &amp; Storage Policy</h1><p className="text-xs mb-8">Last updated: {LAST_UPDATED}</p>
      <LegalContents items={[{ id: 'cookies', label: 'Cookies' }, { id: 'local-storage', label: 'Browser storage' }, { id: 'analytics', label: 'Analytics and diagnostics' }, { id: 'manage', label: 'Manage storage' }]} /><div className="space-y-7">
  <section id="cookies"><h2 className="text-white text-base font-medium mb-2">Cookies</h2><p>PerpsX does not set browser cookies in its application code. Authentication and embedded-wallet providers may have their own browser behavior when their service is used; consult their policies for details.</p></section>
  <section id="local-storage"><h2 className="text-white text-base font-medium mb-2">Browser storage</h2><p>PerpsX uses localStorage for settings, account labels and roles, a capped audit log, authentication state, Polymarket API session credentials, the storage-notice preference, and optional diagnostics consent. It uses sessionStorage for a short-lived order idempotency key. These are used to provide core app functionality and are not advertising trackers.</p></section>
  <section id="analytics"><h2 className="text-white text-base font-medium mb-2">Analytics and diagnostics</h2><p>PerpsX does not include product analytics. Optional Sentry diagnostics are disabled unless the operator configures a DSN and you opt in through the app.</p></section>
  <section id="manage"><h2 className="text-white text-base font-medium mb-2">Manage storage</h2><p>Use Settings → Privacy to review and clear PerpsX browser data, or use your browser’s site-data controls. Clearing storage may sign you out and remove preferences.</p></section>
</div></article>; }
