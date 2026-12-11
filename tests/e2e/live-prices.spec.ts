import { expect, test } from '@playwright/test';
import { go, watchErrors } from './helpers';

/**
 * The real exchange is replaced by a local mock (Playwright routeWebSocket), so this checks the
 * client: subscribe message, parsing, rendering and the live badge. It does not prove Coinbase is reachable.
 */
test('live prices widget subscribes to the Coinbase ticker and renders streamed prices', async ({ page }) => {
  const errors = watchErrors(page);
  const subscriptions: unknown[] = [];
  await page.routeWebSocket('wss://advanced-trade-ws.coinbase.com/', (ws) => {
    ws.onMessage((m) => {
      const msg = JSON.parse(String(m));
      subscriptions.push(msg);
      if (msg.channel !== 'ticker') return;
      let price = 97000;
      const send = () => {
        price += 12.34;
        ws.send(JSON.stringify({ channel: 'ticker', timestamp: new Date().toISOString(), events: [{ type: 'update', tickers: [{ product_id: 'BTC-USD', price: price.toFixed(2), price_percent_chg_24_h: '1.5' }] }] }));
      };
      send();
      const t = setInterval(send, 200);
      ws.onClose(() => clearInterval(t));
    });
  });

  await page.goto('/');
  await page.getByText('Explore the demo').click();
  await expect(page.getByText('Demo mode.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Customize' }).click();
  await page.getByRole('button', { name: 'Add widget' }).click();
  await page.getByRole('button', { name: /Live prices/ }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Add widget' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Done', exact: true }).click();

  const widget = page.locator('section').filter({ has: page.getByText('Live prices', { exact: true }) });
  await expect(widget.getByText('Live · Coinbase')).toBeVisible({ timeout: 10_000 });
  await expect(widget.getByText(/\$97,0\d\d\.\d\d/)).toBeVisible();
  await expect(widget.getByText('+1.50%')).toBeVisible();
  expect(subscriptions).toContainEqual({ type: 'subscribe', channel: 'ticker', product_ids: ['BTC-USD'] });
  expect(subscriptions).toContainEqual({ type: 'subscribe', channel: 'heartbeats' });

  // Investments streams the same feed for crypto holdings and can save the live price.
  await go(page, '/investments');
  const btc = page.getByRole('row').filter({ hasText: 'Bitcoin' });
  await expect(btc.getByText('Live · Coinbase')).toBeVisible({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Save live prices' }).click();
  await expect(page.getByText(/Saved \d+ live price/)).toBeVisible();
  expect(errors, errors.join('\n')).toEqual([]);
});
