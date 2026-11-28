import { expect, open, test } from './fixtures.ts';

test.describe('checkout', () => {
  test.beforeEach(async ({ loginAs, emptyCart }) => {
    await loginAs('reader');
    await emptyCart();
  });

  test('small order pays shipping and 8% tax', async ({ page, addToCart }) => {
    await addToCart('b1'); // $14.99
    await open(page, '#/checkout');
    await expect(page.getByTestId('subtotal')).toHaveText('$14.99');
    await expect(page.getByTestId('shipping')).toHaveText('$4.99');
    await expect(page.getByTestId('tax')).toHaveText('$1.20');
    await expect(page.getByTestId('total')).toHaveText('$21.18');
  });

  test('orders from $50 ship free', async ({ page, addToCart }) => {
    await addToCart('b4'); // $45
    await addToCart('b2'); // $12.50
    await open(page, '#/checkout');
    await expect(page.getByTestId('shipping')).toHaveText('Free');
    await expect(page.getByTestId('total')).toHaveText('$62.10');
  });

  test('SAVE10 takes 10% off', async ({ page, addToCart }) => {
    await addToCart('b3'); // $39
    await open(page, '#/checkout');
    await page.getByTestId('code').fill('save10');
    await page.getByTestId('apply-code').click();
    await expect(page.getByTestId('discount')).toHaveText('-$3.90');
    await expect(page.getByTestId('total')).toHaveText('$42.90');
  });

  test('BOOKWORM takes $5 off orders of $30 or more', async ({ page, addToCart }) => {
    await addToCart('b3'); // $39
    await open(page, '#/checkout');
    await page.getByTestId('code').fill('BOOKWORM');
    await page.getByTestId('apply-code').click();
    await expect(page.getByTestId('discount')).toHaveText('-$5.00');
    await expect(page.getByTestId('total')).toHaveText('$41.71');
  });

  test('an unknown code is refused and blocks the order', async ({ page, addToCart }) => {
    await addToCart('b1');
    await open(page, '#/checkout');
    await page.getByTestId('code').fill('FREEBOOKS');
    await page.getByTestId('apply-code').click();
    await expect(page.getByTestId('code-error')).toHaveText('Unknown discount code FREEBOOKS.');
    await expect(page.getByTestId('place-order')).toBeDisabled();
  });

  test('placing an order shows the confirmation and empties the cart', async ({ page, addToCart }) => {
    await addToCart('b6'); // $22.75
    await open(page, '#/checkout');
    await page.getByTestId('place-order').click();
    await expect(page.getByTestId('order-confirmation')).toContainText('is placed');
    await expect(page.getByTestId('order-total')).toHaveText('$29.56');
    await open(page, '#/cart');
    await expect(page.getByTestId('cart-empty')).toBeVisible();
  });

  test('checkout with an empty cart says so', async ({ page }) => {
    await open(page, '#/checkout');
    await expect(page.getByTestId('checkout-error')).toHaveText('Your cart is empty.');
  });
});
