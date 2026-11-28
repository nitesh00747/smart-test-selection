import { api } from './api.js';
import { escapeHtml, money } from './format.js';

export async function renderCheckout(view, { navigate }) {
  let code = '';
  async function draw() {
    const { items, quote } = await api(`/api/cart?code=${encodeURIComponent(code)}`);
    if (items.length === 0) {
      view.innerHTML = `<h1 data-test="title">Checkout</h1><p class="error" data-test="checkout-error">Your cart is empty.</p>`;
      return;
    }
    view.innerHTML = `
      <h1 data-test="title">Checkout</h1>
      <form class="row" data-test="code-form">
        <input name="code" placeholder="Discount code" value="${escapeHtml(code)}" data-test="code">
        <button type="submit" data-test="apply-code">Apply</button>
      </form>
      ${quote.error ? `<p class="error" role="alert" data-test="code-error">${escapeHtml(quote.error)}</p>` : ''}
      <div class="card" data-test="summary">
        <div class="row"><span>Subtotal</span><span data-test="subtotal">${money(quote.subtotal ?? 0)}</span></div>
        ${quote.discount ? `<div class="row"><span>Discount (${escapeHtml(quote.discountNote)})</span><span data-test="discount">-${money(quote.discount)}</span></div>` : ''}
        <div class="row"><span>Shipping</span><span data-test="shipping">${quote.shipping === 0 ? 'Free' : money(quote.shipping ?? 0)}</span></div>
        <div class="row"><span>Tax</span><span data-test="tax">${money(quote.tax ?? 0)}</span></div>
        <div class="row"><strong>Total</strong><strong data-test="total">${money(quote.total ?? 0)}</strong></div>
      </div>
      <button class="primary" data-test="place-order" ${quote.error ? 'disabled' : ''}>Place order</button>`;

    view.querySelector('form').addEventListener('submit', (e) => {
      e.preventDefault();
      code = String(new FormData(e.target).get('code') ?? '').trim();
      draw();
    });
    view.querySelector('[data-test="place-order"]').addEventListener('click', async () => {
      const r = await api('/api/orders', { method: 'POST', body: { code } });
      if (r.error) return;
      navigate(`#/orders/${r.id}`);
    });
  }
  await draw();
}

export async function renderOrder(view, id) {
  const order = await api(`/api/orders/${id}`);
  if (order.error) {
    view.innerHTML = `<p class="error" data-test="not-found">${escapeHtml(order.error)}</p>`;
    return;
  }
  view.innerHTML = `
    <h1 data-test="title">Thank you!</h1>
    <p class="notice" data-test="order-confirmation">Order <span data-test="order-id">${order.id}</span> is placed.</p>
    <p>Total paid: <strong data-test="order-total">${money(order.total)}</strong></p>`;
}
