/**
 * Test fixtures.
 *
 *   app            this worker's own bookshop server (see app-server.ts); baseURL points at it
 *   loginAs(user)  sign in through the API (fast), so only login tests use the login form
 *   emptyCart      the signed-in user's cart, emptied first (carts live in the server's memory)
 *   addToCart      put a book in the cart through the API
 *
 * In recording mode an automatic fixture wraps every test and writes its coverage (see recorder.ts).
 * Tests don't change for that: recording is switched on by TIA_RECORD=1, nothing else.
 */
import { test as base, expect, type Page } from '@playwright/test';
import { startApp, type AppServer } from './app-server.ts';
import { recordTest, serverCoverage } from './recorder.ts';

export const USERS = {
  reader: { username: 'reader', password: 'books123', name: 'Riley Reader' },
  critic: { username: 'critic', password: 'books123', name: 'Casey Critic' },
} as const;
type UserName = keyof typeof USERS;

const RECORD = process.env.TIA_RECORD === '1';

type Fixtures = {
  loginAs: (user: UserName) => Promise<void>;
  emptyCart: () => Promise<void>;
  addToCart: (bookId: string, qty?: number) => Promise<void>;
  tiaRecord: void;
};

export const test = base.extend<Fixtures, { app: AppServer }>({
  app: [
    async ({}, use) => {
      const app = await startApp({ coverage: RECORD });
      if (RECORD) await serverCoverage(app.url); // startup and the health check are nobody's test
      await use(app);
      await app.stop();
    },
    { scope: 'worker' },
  ],
  baseURL: async ({ app }, use) => use(app.url),

  tiaRecord: [
    async ({ browser, page, baseURL }, use, testInfo) => {
      if (!RECORD) return use();
      await recordTest(browser, page, String(baseURL), testInfo, () => use());
    },
    { auto: true },
  ],

  loginAs: async ({ page }, use) => {
    await use(async (user) => {
      const res = await page.request.post('/api/login', { data: USERS[user] });
      expect(res.ok(), `log in as ${user}`).toBe(true);
    });
  },
  emptyCart: async ({ page }, use) => {
    await use(async () => {
      const { items } = await (await page.request.get('/api/cart')).json();
      for (const line of items) await page.request.put('/api/cart', { data: { bookId: line.book.id, qty: 0 } });
    });
  },
  addToCart: async ({ page }, use) => {
    await use(async (bookId, qty = 1) => {
      const res = await page.request.post('/api/cart', { data: { bookId, qty } });
      expect(res.ok(), `add ${bookId} to the cart`).toBe(true);
    });
  },
});

export { expect };

/** Open a page of the app and wait until the view has rendered its title. */
export async function open(page: Page, hash: string) {
  await page.goto(`/${hash}`);
  await expect(page.getByTestId('title').or(page.getByTestId('not-found')).or(page.getByTestId('login-form'))).toBeVisible();
}
