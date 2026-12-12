import { test } from '@playwright/test';
import { go } from './helpers';

/** Captures demo-mode screenshots at the required viewports into docs/screenshots (all data shown is fictional). */
const VIEWPORTS = [
  [1920, 1080],
  [1440, 900],
  [1280, 800],
  [393, 852],
  [390, 844],
  [430, 932],
] as const;
const PAGES = ['/', '/finance', '/wealth', '/business', '/roblox', '/projects', '/tasks', '/calendar', '/goals', '/habits', '/trackers', '/insights?tab=review'];

for (const [w, h] of VIEWPORTS) {
  test(`demo screenshots ${w}x${h}`, async ({ browser }) => {
    const mobile = w < 600;
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile, serviceWorkers: 'block', baseURL: 'http://localhost:4173' });
    const page = await ctx.newPage();
    await page.goto('/');
    await page.getByText('Explore the demo').click();
    await page.waitForTimeout(600);
    for (const p of PAGES) {
      await go(page, p);
      // Let entrance animations (count-up numbers, chart draw-in) settle so shots show final values.
      await page.waitForTimeout(1500);
      const name = p === '/' ? 'dashboard' : p.replace(/^\//, '').replace(/[/?=&]/g, '-');
      await page.screenshot({ path: `docs/screenshots/${w}x${h}/demo-${name}.png` });
    }
    await ctx.close();
  });
}
