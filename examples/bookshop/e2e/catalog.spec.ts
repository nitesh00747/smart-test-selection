import { expect, open, test } from './fixtures.ts';

test.describe('catalogue', () => {
  test('lists every book with its price', async ({ page }) => {
    await open(page, '#/books');
    await expect(page.getByTestId('result-count')).toHaveText('6 book(s)');
    const harbor = page.getByTestId('book').filter({ hasText: 'The Quiet Harbor' });
    await expect(harbor.getByTestId('book-price')).toHaveText('$14.99');
    await expect(page.getByTestId('book').filter({ hasText: 'Patterns of Rain' }).getByTestId('book-price')).toHaveText('$12.50');
  });

  test('search matches titles and authors', async ({ page }) => {
    await open(page, '#/books');
    await page.getByTestId('search').fill('harbor');
    await expect(page.getByTestId('book-title')).toHaveText(['The Quiet Harbor']);
    await page.getByTestId('search').fill('ruiz');
    await expect(page.getByTestId('book-title')).toHaveText(['Practical Testing']);
  });

  test('search with no match says so', async ({ page }) => {
    await open(page, '#/books');
    await page.getByTestId('search').fill('dragons');
    await expect(page.getByTestId('result-count')).toHaveText('No books match your search.');
    await expect(page.getByTestId('book')).toHaveCount(0);
  });

  test('filter by genre', async ({ page }) => {
    await open(page, '#/books');
    await expect(page.getByTestId('genre').locator('option')).toHaveText(['All genres', 'Cooking', 'Fiction', 'History', 'Tech']);
    await page.getByTestId('genre').selectOption('tech');
    await expect(page.getByTestId('book-title')).toHaveText(['Practical Testing', 'Systems at Scale']);
  });
});
