import { expect, test, type Page } from '@playwright/test';

/** Console errors that come from third parties or rate limits, not from PerpsX. */
const IGNORED = [/status of 429/, /privy/i, /walletconnect/i, /Failed to load resource/, /favicon/];

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !IGNORED.some((r) => r.test(m.text()))) errors.push(m.text()); });
  return errors;
}

test('landing page loads with live market stats', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: /start trading/i }).first()).toBeVisible();
  await expect(page.getByText(/markets$/).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('markets list, search and screener', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/markets');
  const rows = page.locator('ul.divide-y > li');
  await expect(rows.nth(9)).toBeVisible();
  await page.getByRole('searchbox', { name: /search markets/i }).fill('BTC');
  await expect(rows.first()).toContainText('BTC');
  await page.getByRole('searchbox', { name: /search markets/i }).fill('');
  await page.getByRole('button', { name: /screener/i }).click();
  await page.getByRole('button', { name: 'Negative funding' }).click();
  await expect(page.locator('#market-screener [role=status]')).toContainText('ranked by the preset');
  expect(errors).toEqual([]);
});

test('terminal: chart, order ticket and size by risk', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/trade/6');
  await expect(page.getByRole('heading', { name: /BTC-USD/ }).first()).toBeAttached();
  await expect(page.locator('canvas').first()).toBeVisible();
  await expect(page.getByRole('radiogroup', { name: 'Order side' }).getByRole('radio', { name: 'Long' })).toBeVisible();

  await page.getByRole('button', { name: 'Size by risk' }).click();
  await page.getByLabel('Risk (pUSD)').fill('50');
  const markText = await page.getByLabel('Stop price (below entry)').getAttribute('placeholder');
  expect(markText).toBeTruthy();
  const stop = Number(markText!.replace(/,/g, ''));
  await page.getByLabel('Stop price (below entry)').fill(String(Math.floor(stop)));
  await expect(page.getByText('Loss at stop')).toBeVisible();
  await page.getByRole('button', { name: /^Use size/ }).click();
  await expect(page.getByLabel('Stop loss')).toHaveValue(String(Math.floor(stop)));
  expect(errors).toEqual([]);
});

test('public market page has metadata and a trade link', async ({ page }) => {
  await page.goto('/markets/btc');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('BTC perpetual futures');
  await expect(page).toHaveTitle(/BTC Perpetual Futures: Price & Funding Rate \| PerpsX/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/markets\/btc$/);
  await expect(page.getByRole('link', { name: /Trade BTC/ })).toHaveAttribute('href', /\/trade\//);
  const res = await page.request.get('/markets/not-a-market');
  expect(res.status()).toBe(404);
});

test('legal pages and robots are served', async ({ page }) => {
  for (const path of ['/legal/terms', '/legal/privacy', '/legal/risk']) {
    const res = await page.goto(path);
    expect(res?.status()).toBe(200);
    await expect(page.getByText(/TODO\(/)).toHaveCount(0);
  }
  const robots = await page.request.get('/robots.txt');
  expect(await robots.text()).toContain('Sitemap:');
});

test('search engines get structured data, a sitemap and noindex on account pages', async ({ page }) => {
  await page.goto('/');
  const ld = await page.locator('script[type="application/ld+json"]').first().textContent();
  expect(ld).toContain('"WebApplication"');
  const sitemap = await (await page.request.get('/sitemap.xml')).text();
  expect(sitemap).toContain('/docs/quickstart');
  expect(sitemap).toContain('/markets/btc');
  await page.goto('/wallet');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
});
