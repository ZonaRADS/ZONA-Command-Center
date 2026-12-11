import { expect, type Page } from '@playwright/test';

export const ROUTES = ['/', '/insights', '/finance', '/wealth', '/investments', '/business', '/roblox', '/projects', '/ai', '/tasks', '/calendar', '/notes', '/goals', '/habits', '/time', '/career', '/learning', '/life', '/trackers', '/settings'];

/** Collects console errors and uncaught exceptions for the whole test. */
// Public market-data sockets are unreachable from some test networks; the app retries with backoff.
const NETWORK_NOISE = [/WebSocket connection to 'wss:\/\/(advanced-trade-ws\.coinbase\.com|ws\.kraken\.com)/];

export function watchErrors(page: Page, extraAllow: RegExp[] = []) {
  const allow = [...NETWORK_NOISE, ...extraAllow];
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error' && !allow.some((r) => r.test(m.text()))) errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(String(e)));
  return errors;
}

/** Client-side navigation (keeps the in-memory demo session). */
export async function go(page: Page, path: string) {
  await page.evaluate((p) => {
    history.pushState(null, '', p);
    dispatchEvent(new PopStateEvent('popstate'));
  }, path);
  await page.waitForLoadState('networkidle');
}

export async function finishOnboarding(page: Page) {
  await expect(page.getByText(/Step 1 of/)).toBeVisible();
  const open = page.getByRole('button', { name: 'Open ZONA' });
  const next = page.getByRole('button', { name: 'Continue' });
  for (let i = 0; i < 8; i++) {
    await expect(open.or(next)).toBeVisible();
    if (await open.isVisible()) {
      await open.click();
      await expect(page.getByText(/Step \d of/)).toHaveCount(0);
      return;
    }
    const label = await page.getByText(/Step \d of/).textContent();
    await next.click();
    await expect(page.getByText(/Step \d of/)).not.toHaveText(label ?? '');
  }
  throw new Error('Onboarding did not finish');
}

/**
 * Enters real mode from the welcome screen and finishes onboarding if it appears.
 * Waits for one of the two outcomes (onboarding or app shell) instead of sampling visibility once,
 * because synced settings can arrive just after first render.
 */
export async function enterRealMode(page: Page) {
  await page.getByText('Open my command center').click();
  const onboarding = page.getByText(/Step 1 of/);
  const shell = page.getByRole('main');
  await expect(onboarding.or(shell).first()).toBeVisible({ timeout: 15000 });
  if (await onboarding.isVisible()) await finishOnboarding(page);
  await expect(shell).toBeVisible();
}
