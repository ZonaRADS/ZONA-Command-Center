// Rasterizes the SVG brand marks into the PNG icons a PWA needs (uses local Chrome via Playwright).
// Usage: node scripts/gen-icons.mjs   (set CHROME_PATH if Chrome is not at the default location)
import { chromium } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';

const rounded = readFileSync('public/icons/icon.svg', 'utf8');
const square = readFileSync('public/icons/maskable.svg', 'utf8');
const jobs = [
  ['public/icons/icon-192.png', rounded, 192],
  ['public/icons/icon-512.png', rounded, 512],
  ['public/icons/maskable-512.png', square, 512],
  ['public/icons/apple-touch-icon.png', square, 180],
  ['public/icons/favicon-32.png', rounded, 32],
];
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, channel: process.env.CHROME_PATH ? undefined : 'chrome' });
const page = await browser.newPage();
for (const [out, svg, size] of jobs) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`);
  writeFileSync(out, await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } }));
  console.log('wrote', out);
}
await browser.close();
