import { expect, open, test } from './fixtures.ts';

test.describe('book page', () => {
  test('shows title, author and price', async ({ page }) => {
    await open(page, '#/books');
    await page.getByTestId('book-title').filter({ hasText: 'Bread and Time' }).click();
    await expect(page.getByTestId('title')).toHaveText('Bread and Time');
    await expect(page.getByTestId('author')).toHaveText('by Sami Haddad');
    await expect(page.getByTestId('price')).toHaveText('$22.75');
  });

  test('unknown book shows not found', async ({ page }) => {
    await open(page, '#/books/nope');
    await expect(page.getByTestId('not-found')).toHaveText('No such book.');
  });

  test('a book without reviews says so', async ({ page }) => {
    await open(page, '#/books/b4');
    await expect(page.getByTestId('no-reviews')).toBeVisible();
    await expect(page.getByTestId('rating')).toHaveText('No ratings yet');
  });
});

test.describe('reviews', () => {
  test('a posted review shows up with the average rating', async ({ page, loginAs }) => {
    await loginAs('critic');
    await open(page, '#/books/b5');
    await page.getByTestId('review-rating').selectOption('4');
    await page.getByTestId('review-text').fill('Lovely maps and a clear story.');
    await page.getByTestId('review-submit').click();
    await expect(page.getByTestId('review').last()).toContainText('Casey Critic');
    await expect(page.getByTestId('rating')).toContainText('4.0');
  });

  test('a review that is too short is refused', async ({ page, loginAs }) => {
    await loginAs('critic');
    await open(page, '#/books/b2');
    await page.getByTestId('review-text').fill('Meh.');
    await page.getByTestId('review-submit').click();
    await expect(page.getByTestId('review-error')).toHaveText('Please write at least 10 characters.');
  });
});
