import { type Page } from '@playwright/test';
import { test, expect } from 'smart-test-selection/playwright';

// Every test gets its own list, so tests never see each other's notes
async function openList(page: Page) {
  await page.goto(`/?list=${test.info().testId}`);
  await expect(page.locator('#summary')).toHaveText('No notes yet.');
}

async function submit(page: Page, text: string) {
  await page.getByLabel('New note').fill(text);
  await page.getByRole('button', { name: 'Add' }).click();
}

/** Add a note and wait until it is in the list (the form clears when the server answers) */
async function add(page: Page, text: string) {
  await submit(page, text);
  await expect(page.locator('#notes li span').filter({ hasText: text })).toBeVisible();
  await expect(page.getByLabel('New note')).toHaveValue('');
}

test('add a note', async ({ page }) => {
  await openList(page);
  await add(page, 'Buy milk');
  await expect(page.locator('#notes li span')).toHaveText(['Buy milk']);
  await expect(page.locator('#summary')).toHaveText('1 of 1 left');
});

test('an empty note is refused', async ({ page }) => {
  await openList(page);
  await submit(page, '   ');
  await expect(page.locator('#error')).toHaveText('Note text is required.');
});

test('a note over 140 characters is refused', async ({ page }) => {
  await openList(page);
  await submit(page, 'x'.repeat(141));
  await expect(page.locator('#error')).toHaveText('Keep notes under 140 characters.');
});

test('ticking a note marks it done', async ({ page }) => {
  await openList(page);
  await add(page, 'Call the bank');
  await page.getByLabel('Done').check();
  await expect(page.locator('#notes li')).toHaveClass(/done/);
  await expect(page.locator('#summary')).toHaveText('All done!');
});

test('delete a note', async ({ page }) => {
  await openList(page);
  await add(page, 'Temporary');
  await page.getByRole('button', { name: 'Delete' }).click();
  await expect(page.locator('#notes li')).toHaveCount(0);
});

test('filter active and done notes', async ({ page }) => {
  await openList(page);
  await add(page, 'One');
  await add(page, 'Two');
  await page.locator('#notes li').filter({ hasText: 'One' }).getByLabel('Done').check();
  await page.getByRole('button', { name: 'Active' }).click();
  await expect(page.locator('#notes li span')).toHaveText(['Two']);
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page.locator('#notes li span')).toHaveText(['One']);
});

test('notes survive a reload', async ({ page }) => {
  await openList(page);
  await add(page, 'Keep me');
  await page.reload();
  await expect(page.locator('#notes li span')).toHaveText(['Keep me']);
});
