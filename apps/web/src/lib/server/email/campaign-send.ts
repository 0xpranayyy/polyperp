import 'server-only';
import { createElement } from 'react';
import { ProductUpdateEmail } from '@/emails';
import { APP_URL } from '@/lib/brand';
import { sendEmail } from './send';
import { unsubscribeUrl } from './subscriptions';
import { trackedUrl, type Campaign, type Sender } from './campaigns';

/** Sends one campaign email through Resend, with one-click unsubscribe from product email. */
export const resendCampaignSender: Sender = async (to, c: Campaign) => {
  const unsub = unsubscribeUrl(APP_URL, to.address, 'product');
  await sendEmail({
    to: to.email,
    subject: c.content.title,
    react: createElement(ProductUpdateEmail, { appUrl: APP_URL, unsubscribeUrl: unsub, ...c.content, ctaUrl: trackedUrl(c.content.ctaUrl, c.id) }),
    kind: 'marketing',
    unsubscribeUrl: unsub,
    tag: `campaign-${c.id}`,
  });
};
