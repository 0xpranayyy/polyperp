import { expect, test } from '@playwright/test';

test('trade page fits a phone screen', async ({ page }) => {
  await page.goto('/trade/6');
  await expect(page.locator('canvas').first()).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
