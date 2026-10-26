import { expect, test } from '@playwright/test';

test('trade route respects beta access and stays within a phone viewport', async ({ page }) => {
  await page.goto('/trade/6');
  const tradeChart = page.locator('canvas').first();
  const inviteHeading = page.getByRole('heading', { name: 'Access by invitation' });

  // This smoke project has no entitled beta identity or test database. Verify
  // the server gate instead of waiting 30s for a trading canvas it cannot reach.
  if (await inviteHeading.isVisible().catch(() => false)) {
    await expect(page).toHaveURL(/\/invite(?:\?|$)/);
  } else {
    await expect(tradeChart).toBeVisible();
  }

  if (await inviteHeading.isVisible().catch(() => false)) {
    // This route intentionally omits app chrome; it must keep the sign-in or
    // access-retry action visible without relying on the hidden account menu.
    const accessAction = page.getByRole('button', { name: /Connect wallet|Check again/ });
    await expect(accessAction).toBeVisible();
  }

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
