import { api } from './api.js';
import { escapeHtml, money, price } from './format.js';

export async function renderCart(view, { code = '' } = {}) {
  const { items, quote } = await api(`/api/cart?code=${encodeURIComponent(code)}`);
  if (items.length === 0) {
    view.innerHTML = `<h1 data-test="title">Your cart</h1><p data-test="cart-empty">Your cart is empty.</p>`;
    return;
  }
  view.innerHTML = `
    <h1 data-test="title">Your cart</h1>
    ${items
      .map(
        (l) => `<div class="card row" data-test="line" data-book-id="${l.book.id}">
          <span data-test="line-title">${escapeHtml(l.book.title)}</span>
          <input type="number" min="0" max="10" value="${l.qty}" data-test="line-qty" aria-label="Quantity of ${escapeHtml(l.book.title)}">
          <span data-test="line-price">${price(l.book.price * l.qty)}</span>
        </div>`,
      )
      .join('')}
    <div class="card">
      <div class="row"><span>Subtotal</span><span data-test="subtotal">${money(quote.subtotal)}</span></div>
      <div class="row"><span>Total before checkout</span><span data-test="estimate">${money(quote.total)}</span></div>
    </div>
    <a href="#/checkout"><button class="primary" data-test="go-checkout">Checkout</button></a>`;

  for (const input of view.querySelectorAll('[data-test="line-qty"]')) {
    input.addEventListener('change', async (e) => {
      const bookId = e.target.closest('[data-book-id]').dataset.bookId;
      await api('/api/cart', { method: 'PUT', body: { bookId, qty: Number(e.target.value) } });
      await renderCart(view, { code });
    });
  }
}
