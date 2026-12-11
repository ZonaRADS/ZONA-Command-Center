import { expect, test, type Browser, type Page } from '@playwright/test';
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

type PulledRecord = { id: string; version: number; deleted: boolean; data: { title?: string } | null };
async function serverTitle(page: Page, id: string) {
  const res = await page.request.get('/api/sync/pull?since=0');
  const rec = ((await res.json()).records as PulledRecord[]).find((r) => r.id === id);
  return rec?.data?.title;
}

async function openDevice(browser: Browser, baseURL: string | undefined) {
  const ctx = await browser.newContext({ baseURL, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  await page.goto('/');
  await page.getByText('Open my command center').click();
  if (await page.getByText(/Step 1 of/).isVisible({ timeout: 4000 }).catch(() => false)) await finishOnboarding(page);
  return { ctx, page };
}

async function renameTask(page: Page, from: string, to: string) {
  await page.locator('button', { hasText: from }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Title' }).fill(to);
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText(to)).toBeVisible();
}

/** Same record edited on two devices while one is offline: nothing is overwritten silently, the owner chooses. */
test('concurrent edits raise a conflict and the chosen version wins everywhere', async ({ browser, baseURL }) => {
  const stamp = Date.now();
  const original = `Conflict task ${stamp}`;
  const a = await openDevice(browser, baseURL);
  const errorsA = watchErrors(a.page);
  await go(a.page, '/tasks');
  const input = a.page.getByPlaceholder(/Add a task/);
  await input.fill(original);
  await input.press('Enter');
  let id = '';
  await expect
    .poll(async () => {
      const recs = (await (await a.page.request.get('/api/sync/pull?since=0')).json()).records as PulledRecord[];
      id = recs.find((r) => r.data?.title === original)?.id ?? '';
      return id;
    }, { timeout: 15000 })
    .not.toBe('');

  const b = await openDevice(browser, baseURL);
  await go(b.page, '/tasks');
  await expect(b.page.getByText(original)).toBeVisible({ timeout: 15000 });

  // Device B goes offline and edits; device A edits the same task online.
  await b.ctx.setOffline(true);
  await renameTask(b.page, original, `${original} (edited on B)`);
  await renameTask(a.page, original, `${original} (edited on A)`);
  await expect.poll(() => serverTitle(a.page, id), { timeout: 15000 }).toBe(`${original} (edited on A)`);

  // B reconnects: its push is based on a stale version, so the Worker rejects it and B shows the conflict.
  await b.ctx.setOffline(false);
  await b.page.evaluate(() => dispatchEvent(new Event('online')));
  const conflict = b.page.getByRole('dialog', { name: /sync conflict/ });
  await expect(conflict).toBeVisible({ timeout: 15000 });
  await expect(conflict).toContainText('edited on B');
  await expect(conflict).toContainText('edited on A');
  // The server still holds A's version: nothing was overwritten while the conflict is open.
  expect(await serverTitle(a.page, id)).toBe(`${original} (edited on A)`);

  await conflict.getByRole('button', { name: "Keep this device's version" }).click();
  await expect(conflict).toHaveCount(0);
  await expect.poll(() => serverTitle(a.page, id), { timeout: 15000 }).toBe(`${original} (edited on B)`);

  // Device A picks up the resolution on its next sync.
  await a.page.evaluate(() => dispatchEvent(new Event('focus')));
  await expect(a.page.getByText(`${original} (edited on B)`)).toBeVisible({ timeout: 15000 });
  expect(errorsA, errorsA.join('\n')).toEqual([]);
  await a.ctx.close();
  await b.ctx.close();
});

test('API responses are never cached by the browser and security headers are present', async ({ request }) => {
  const api = await request.get('/api/sync/stats');
  expect(api.headers()['cache-control']).toContain('no-store');
  const page = await request.get('/');
  expect(page.headers()['content-security-policy']).toContain("script-src 'self'");
  expect(page.headers()['x-frame-options']).toBe('DENY');
  expect(page.headers()['x-content-type-options']).toBe('nosniff');
});
