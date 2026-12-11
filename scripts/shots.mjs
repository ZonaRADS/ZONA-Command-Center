/* global history, dispatchEvent, PopStateEvent */
// Visual check helper: opens the built app in demo mode and captures screenshots.
// Usage: node scripts/shots.mjs [baseUrl] [outDir] [routes(comma)] [viewports(comma, e.g. 1440x900,390x844)]
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const base = process.argv[2] || 'http://localhost:4173';
const out = process.argv[3] || 'screenshots';
const routes = (process.argv[4] || '/').split(',');
const viewports = (process.argv[5] || '1440x900').split(',').map((v) => v.split('x').map(Number));
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome' });
let errors = 0;
for (const [w, h] of viewports) {
  const mobile = w < 600;
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  page.on('console', (m) => {
    if (m.type() === 'error') {
      errors++;
      console.log(`[console.error ${w}x${h}]`, m.text().slice(0, 300));
    }
  });
  page.on('pageerror', (e) => {
    errors++;
    console.log(`[pageerror ${w}x${h}]`, String(e).slice(0, 300));
  });
  await page.goto(base + '/');
  await page.getByText('Explore the demo').click();
  await page.waitForTimeout(900);
  for (const r of routes) {
    await page.evaluate((p) => {
      history.pushState(null, '', p);
      dispatchEvent(new PopStateEvent('popstate'));
    }, r);
    await page.waitForTimeout(700);
    const name = `${out}/${(r === '/' ? 'home' : r.replace(/^\//, '').replace(/[/?=&]/g, '_'))}-${w}x${h}.png`;
    await page.screenshot({ path: name, fullPage: process.env.FULL === '1' });
    console.log('shot', name);
  }
  await ctx.close();
}
await browser.close();
console.log('console errors:', errors);
