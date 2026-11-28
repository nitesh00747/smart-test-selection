import { api } from './api.js';
import { escapeHtml, price, stars } from './format.js';

export async function renderBook(view, id) {
  const r = await api(`/api/books/${id}`);
  if (r.error) {
    view.innerHTML = `<p class="error" data-test="not-found">${escapeHtml(r.error)}</p>`;
    return;
  }
  const { book, reviews, average } = r;
  view.innerHTML = `
    <h1 data-test="title">${escapeHtml(book.title)}</h1>
    <p data-test="author">by ${escapeHtml(book.author)}</p>
    <p data-test="price">${price(book.price)}</p>
    <p data-test="rating">${stars(average)}</p>
    <button class="primary" data-test="add-to-cart">Add to cart</button>
    <p class="notice hidden" role="status" data-test="added"></p>
    <h2>Reviews</h2>
    <div data-test="reviews">${
      reviews.length
        ? reviews.map((rv) => `<div class="card" data-test="review"><strong>${escapeHtml(rv.by)}</strong> ${'★'.repeat(rv.rating)}<p>${escapeHtml(rv.text)}</p></div>`).join('')
        : '<p data-test="no-reviews">No reviews yet.</p>'
    }</div>
    <form class="card" data-test="review-form">
      <label>Rating <select name="rating" data-test="review-rating">${[5, 4, 3, 2, 1].map((n) => `<option>${n}</option>`).join('')}</select></label>
      <textarea name="text" rows="3" data-test="review-text" placeholder="What did you think?"></textarea>
      <p class="error hidden" role="alert" data-test="review-error"></p>
      <button type="submit" data-test="review-submit">Post review</button>
    </form>`;

  view.querySelector('[data-test="add-to-cart"]').addEventListener('click', async () => {
    const res = await api('/api/cart', { method: 'POST', body: { bookId: book.id, qty: 1 } });
    const note = view.querySelector('[data-test="added"]');
    note.textContent = res.error ? res.error : `Added "${book.title}" to your cart.`;
    note.classList.remove('hidden');
  });

  view.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = new FormData(e.target);
    const res = await api(`/api/books/${book.id}/reviews`, { method: 'POST', body: { rating: Number(form.get('rating')), text: form.get('text') } });
    if (res.error) {
      const box = view.querySelector('[data-test="review-error"]');
      box.textContent = res.error;
      box.classList.remove('hidden');
      return;
    }
    await renderBook(view, id);
  });
}
