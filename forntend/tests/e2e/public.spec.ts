import { expect, test } from '@playwright/test';

test('landing and authentication navigation', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Every conversation/i })).toBeVisible();
  await page.getByRole('link', { name: 'Join Sokvia' }).click();
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
});
