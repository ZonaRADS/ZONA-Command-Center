import { expect, test } from '@playwright/test';
import { finishOnboarding, go, watchErrors } from './helpers';

/**
 * Two independent browser contexts act as two devices against the same Worker + D1.
 * Auth uses the localhost-only development bypass (ENVIRONMENT=development); production requires passkeys.
 */
test('a task created on one device syncs to another device through the Worker', async ({ browser, baseURL }) => {
  const title = `Synced task ${Date.now()}`;
  const deviceA = await browser.newContext({ baseURL, serviceWorkers: 'block' });
  const a = await deviceA.newPage();
  const errorsA = watchErrors(a);
  await a.goto('/');
  await a.getByText('Open my command center').click();
  if (await a.getByText(/Step 1 of/).isVisible({ timeout: 5000 }).catch(() => false)) await finishOnboarding(a);
  await go(a, '/tasks');
  const input = a.getByPlaceholder(/Add a task/);
  await input.fill(title);
  await input.press('Enter');
  await expect(a.getByText(title)).toBeVisible();
  // Wait for the outbox to flush to the server.
  await expect.poll(async () => (await (await a.request.get('/api/sync/pull?since=0')).json()).records.some((r: { data: { title?: string } | null }) => r.data?.title === title), { timeout: 15000 }).toBe(true);

  const deviceB = await browser.newContext({ baseURL, serviceWorkers: 'block' });
  const b = await deviceB.newPage();
  await b.goto('/');
  await b.getByText('Open my command center').click();
  // Settings (including "onboarded") sync too, so device B may skip onboarding.
  if (await b.getByText(/Step 1 of/).isVisible({ timeout: 4000 }).catch(() => false)) await finishOnboarding(b);
  await go(b, '/tasks');
  await expect(b.getByText(title)).toBeVisible({ timeout: 15000 });

  expect(errorsA, errorsA.join('\n')).toEqual([]);
  await deviceA.close();
  await deviceB.close();
});

test('API responses are never cached by the browser and security headers are present', async ({ request }) => {
  const api = await request.get('/api/sync/stats');
  expect(api.headers()['cache-control']).toContain('no-store');
  const page = await request.get('/');
  expect(page.headers()['content-security-policy']).toContain("script-src 'self'");
  expect(page.headers()['x-frame-options']).toBe('DENY');
  expect(page.headers()['x-content-type-options']).toBe('nosniff');
});
