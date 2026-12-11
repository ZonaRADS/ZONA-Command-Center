import { expect, test } from '@playwright/test';
import { ROUTES, finishOnboarding, go, watchErrors } from './helpers';

test.describe('demo mode', () => {
  test('loads clearly labelled fictional data and renders every module without errors', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/');
    await page.getByText('Explore the demo').click();
    await expect(page.getByText('Demo mode.', { exact: false })).toBeVisible();
    for (const r of ROUTES) {
      await go(page, r);
      await expect(page.locator('h1').first(), `h1 on ${r}`).toBeVisible();
    }
    expect(errors, errors.join('\n')).toEqual([]);
  });
});

test.describe('real mode (no backend: local-only)', () => {
  test('starts empty, never shows demo data, and persists entries after reload', async ({ page }) => {
    // The app probes /api/auth/session; a static host answers 404, which is how local-only mode is detected.
    const errors = watchErrors(page, [/Failed to load resource: the server responded with a status of 404/]);
    await page.goto('/');
    await page.getByText('Open my command center').click();
    await finishOnboarding(page);
    await expect(page.getByText('Demo mode.', { exact: false })).toHaveCount(0);

    // Empty state: none of the demo's fictional names appear anywhere.
    for (const r of ['/finance', '/roblox', '/projects', '/business']) {
      await go(page, r);
      await expect(page.locator('body')).not.toContainText(/Skyline Tycoon|Pixel Forge|Northwind/);
    }

    // Create a task and confirm it survives a full reload (IndexedDB persistence).
    await go(page, '/tasks');
    const input = page.getByPlaceholder(/Add a task/);
    await input.fill('E2E persistence check');
    await input.press('Enter');
    await expect(page.getByText('E2E persistence check')).toBeVisible();
    await page.reload();
    await go(page, '/tasks');
    await expect(page.getByText('E2E persistence check')).toBeVisible();
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('demo data stays isolated from real data', async ({ page }) => {
    await page.goto('/');
    await page.getByText('Explore the demo').click();
    await expect(page.getByText('Demo mode.', { exact: false })).toBeVisible();
    await page.getByRole('button', { name: 'Exit demo' }).first().click();
    // After leaving the demo, the real side must not contain demo records.
    await page.waitForTimeout(500);
    if (await page.getByText('Open my command center').isVisible()) await page.getByText('Open my command center').click();
    if (await page.getByText(/Step 1 of/).isVisible()) await finishOnboarding(page);
    await go(page, '/projects');
    await expect(page.locator('body')).not.toContainText(/ZONA Command Center — |Skyline Tycoon/);
  });
});
