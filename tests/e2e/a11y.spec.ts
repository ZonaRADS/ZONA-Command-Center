import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { ROUTES, go } from './helpers';

/** Automated WCAG 2.2 A/AA checks (axe-core) on every module in both themes, with demo data so pages are populated. */
for (const theme of ['dark', 'light'] as const) {
  test(`every module passes axe-core WCAG A/AA checks (${theme} theme)`, async ({ page }) => {
    test.setTimeout(240_000);
    await page.addInitScript((t) => {
      if (!localStorage.getItem('zona.prefs.v1')) localStorage.setItem('zona.prefs.v1', JSON.stringify({ appearanceOverride: t }));
    }, theme);
    await page.goto('/');
    await page.getByText('Explore the demo').click();
    await expect(page.getByText('Demo mode.', { exact: false })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    const report: string[] = [];
    for (const r of ROUTES) {
      await go(page, r);
      await expect(page.locator('h1').first()).toBeVisible();
      // Let entrance animations finish so contrast is measured on final colours.
      await page.waitForTimeout(900);
      const res = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      for (const v of res.violations) report.push(`${r} [${v.impact}] ${v.id}: ${v.help} (${v.nodes.length}) e.g. ${v.nodes[0]?.html.slice(0, 160)}`);
    }
    expect(report, report.join('\n')).toEqual([]);
  });
}
