import { expect, open, test, USERS } from './fixtures.ts';

test.describe('login', () => {
  test('a reader can log in', async ({ page }) => {
    await open(page, '#/login');
    await page.getByTestId('username').fill(USERS.reader.username);
    await page.getByTestId('password').fill(USERS.reader.password);
    await page.getByTestId('login-button').click();
    await expect(page.getByTestId('signed-in-as')).toHaveText(USERS.reader.name);
    await expect(page.getByTestId('title')).toHaveText('Books');
  });

  test('a wrong password is refused', async ({ page }) => {
    await open(page, '#/login');
    await page.getByTestId('username').fill(USERS.reader.username);
    await page.getByTestId('password').fill('wrong');
    await page.getByTestId('login-button').click();
    await expect(page.getByTestId('login-error')).toHaveText('Wrong username or password.');
  });

  test('the cart asks you to log in first', async ({ page }) => {
    await open(page, '#/cart');
    await expect(page.getByTestId('login-form')).toBeVisible();
  });
});
