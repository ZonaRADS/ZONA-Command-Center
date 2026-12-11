import { expect, test, type Page } from '@playwright/test';
import { finishOnboarding, go, watchErrors } from './helpers';

const PASS = 'correct horse battery';

async function addTask(page: Page, title: string) {
  await go(page, '/tasks');
  const input = page.getByPlaceholder(/Add a task/);
  await input.fill(title);
  await input.press('Enter');
  await expect(page.getByText(title)).toBeVisible();
}

/** Real (local-only) mode: encrypted backup → change data → replace-restore brings the backup state back. */
test('encrypted backup round-trip restores exactly the backed-up records', async ({ page }, info) => {
  const errors = watchErrors(page, [/status of 404/]);
  await page.goto('/');
  await page.getByText('Open my command center').click();
  await finishOnboarding(page);
  await addTask(page, 'Kept by backup');

  await go(page, '/settings?section=data');
  await page.getByRole('checkbox', { name: /Encrypt with a passphrase/ }).check();
  await page.getByRole('textbox', { name: 'Passphrase', exact: true }).fill(PASS);
  await page.getByRole('textbox', { name: 'Repeat passphrase' }).fill(PASS);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download backup' }).click()]);
  expect(download.suggestedFilename()).toMatch(/^zona-backup-\d{4}-\d{2}-\d{2}\.encrypted\.json$/);
  const file = info.outputPath('backup.json');
  await download.saveAs(file);
  const { readFile } = await import('node:fs/promises');
  const text = await readFile(file, 'utf8');
  // The encrypted file must not contain the plaintext record.
  expect(text).not.toContain('Kept by backup');

  await addTask(page, 'Created after backup');

  await go(page, '/settings?section=data');
  await page.getByRole('button', { name: /Restore from backup/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Restore from backup' });
  await dialog.locator('input[type=file]').setInputFiles(file);
  await dialog.getByRole('textbox', { name: 'Backup passphrase' }).fill('wrong passphrase');
  await dialog.getByRole('button', { name: 'Decrypt' }).click();
  await expect(dialog.getByText('Wrong passphrase or the file is damaged')).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Backup passphrase' }).fill(PASS);
  await dialog.getByRole('button', { name: 'Decrypt' }).click();
  await dialog.getByRole('radio', { name: 'Replace everything' }).click();
  await dialog.getByRole('button', { name: 'Restore' }).click();
  const confirmDlg = page.getByRole('dialog', { name: 'Replace all data?' });
  await confirmDlg.getByRole('textbox').fill('REPLACE');
  await confirmDlg.getByRole('button', { name: 'Replace' }).click();
  await expect(page.getByText('Restore complete')).toBeVisible();

  await go(page, '/tasks');
  await expect(page.getByText('Kept by backup')).toBeVisible();
  await expect(page.getByText('Created after backup')).toHaveCount(0);
  // Survives a reload (restored records are persisted, not just in memory).
  await page.reload();
  await go(page, '/tasks');
  await expect(page.getByText('Kept by backup')).toBeVisible();
  await expect(page.getByText('Created after backup')).toHaveCount(0);
  expect(errors, errors.join('\n')).toEqual([]);
});
