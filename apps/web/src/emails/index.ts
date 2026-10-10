import LiquidationWarningEmail from './liquidation-warning';
import PriceAlertEmail from './price-alert';
import ProductUpdateEmail from './product-update';
import WeeklySummaryEmail from './weekly-summary';
import VerifyEmail from './verify-email';
import WelcomeEmail from './welcome';

/** Every template with its sample props, for previews and tests. */
export const EMAIL_TEMPLATES = {
  'verify-email': { name: 'Verify email', kind: 'transactional', component: VerifyEmail, sample: VerifyEmail.PreviewProps, subject: 'Confirm your email for PerpsX alerts' },
  welcome: { name: 'Welcome', kind: 'transactional', component: WelcomeEmail, sample: WelcomeEmail.PreviewProps, subject: 'Your PerpsX account is ready' },
  'liquidation-warning': { name: 'Liquidation warning', kind: 'transactional', component: LiquidationWarningEmail, sample: LiquidationWarningEmail.PreviewProps, subject: 'BTC-USD long is close to liquidation' },
  'price-alert': { name: 'Price alert', kind: 'transactional', component: PriceAlertEmail, sample: PriceAlertEmail.PreviewProps, subject: 'ETH-USD is above $3,500' },
  'weekly-summary': { name: 'Weekly summary', kind: 'marketing', component: WeeklySummaryEmail, sample: WeeklySummaryEmail.PreviewProps, subject: 'Your week on PerpsX' },
  'product-update': { name: 'Product update', kind: 'marketing', component: ProductUpdateEmail, sample: ProductUpdateEmail.PreviewProps, subject: "What's new in PerpsX" },
} as const;

export type EmailTemplateId = keyof typeof EMAIL_TEMPLATES;
export { VerifyEmail, LiquidationWarningEmail, PriceAlertEmail, ProductUpdateEmail, WeeklySummaryEmail, WelcomeEmail };
