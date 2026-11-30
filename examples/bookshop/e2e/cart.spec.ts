import { expect, open, test } from './fixtures.ts';

test.describe('cart', () => {
  test.beforeEach(async ({ loginAs, emptyCart }) => {
    await loginAs('reader');
    await emptyCart();
  });

  test('add a book from its page', async ({ page }) => {
    await open(page, '#/books/b1');
    await page.getByTestId('add-to-cart').click();
    await expect(page.getByTestId('added')).toHaveText('Added "The Quiet Harbor" to your cart.');
    await page.getByTestId('nav-cart').click();
    await expect(page.getByTestId('line-title')).toHaveText(['The Quiet Harbor']);
  });

  test('changing the quantity updates the subtotal', async ({ page, addToCart }) => {
    await addToCart('b2');
    await open(page, '#/cart');
    await expect(page.getByTestId('subtotal')).toHaveText('$12.50');
    await page.getByTestId('line-qty').fill('3');
    await page.getByTestId('line-qty').dispatchEvent('change');
    await expect(page.getByTestId('line-price')).toHaveText('$37.50');
    await expect(page.getByTestId('subtotal')).toHaveText('$37.50');
  });

  test('quantity 0 removes the line', async ({ page, addToCart }) => {
    await addToCart('b2');
    await open(page, '#/cart');
    await page.getByTestId('line-qty').fill('0');
    await page.getByTestId('line-qty').dispatchEvent('change');
    await expect(page.getByTestId('cart-empty')).toHaveText('Your cart is empty.');
  });
});

// A second browser context: the recorder has no line coverage for it, so whatever it loads counts whole
test('two shoppers keep separate carts', async ({ browser, baseURL, page, loginAs, emptyCart, addToCart }) => {
  await loginAs('reader');
  await emptyCart();
  await addToCart('b3');

  const other = await browser.newContext({ baseURL });
  const critic = await other.newPage();
  await critic.request.post('/api/login', { data: { username: 'critic', password: 'books123' } });
  const own = await (await critic.request.get('/api/cart')).json();
  for (const line of own.items) await critic.request.put('/api/cart', { data: { bookId: line.book.id, qty: 0 } });
  await critic.goto('/#/cart');
  await expect(critic.getByTestId('cart-empty')).toBeVisible();
  await other.close();

  await open(page, '#/cart');
  await expect(page.getByTestId('line-title')).toHaveText(['Practical Testing']);
});
