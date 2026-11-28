import { api } from './api.js';
import { escapeHtml, price } from './format.js';

export async function renderCatalog(view) {
  view.innerHTML = `
    <h1 data-test="title">Books</h1>
    <div class="row">
      <input type="search" placeholder="Search title or author" data-test="search">
      <select data-test="genre"><option value="">All genres</option></select>
    </div>
    <p data-test="result-count"></p>
    <div data-test="results"></div>`;
  const search = view.querySelector('[data-test="search"]');
  const genre = view.querySelector('[data-test="genre"]');

  async function refresh() {
    const params = new URLSearchParams({ q: search.value, genre: genre.value });
    const { books, genres } = await api(`/api/books?${params}`);
    if (genre.options.length === 1) {
      for (const g of genres) genre.add(new Option(g[0].toUpperCase() + g.slice(1), g));
    }
    view.querySelector('[data-test="result-count"]').textContent = books.length === 0 ? 'No books match your search.' : `${books.length} book(s)`;
    view.querySelector('[data-test="results"]').innerHTML = books
      .map(
        (b) => `<div class="card row" data-test="book" data-book-id="${b.id}">
          <a href="#/books/${b.id}" data-test="book-title">${escapeHtml(b.title)}</a>
          <span data-test="book-author">${escapeHtml(b.author)}</span>
          <span data-test="book-price">${price(b.price)}</span>
        </div>`,
      )
      .join('');
  }

  search.addEventListener('input', refresh);
  genre.addEventListener('change', refresh);
  await refresh();
}
