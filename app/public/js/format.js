/** Shared formatting: used by the catalogue, the book page, the cart and checkout. */
export function money(cents) {
  return `$${(cents / 100).toFixed(2)}`;
}

export function price(dollars) {
  return money(Math.round(dollars * 100));
}

export function stars(rating) {
  if (rating === null || rating === undefined) return 'No ratings yet';
  const full = Math.round(rating);
  return `${'★'.repeat(full)}${'☆'.repeat(5 - full)} ${rating.toFixed(1)}`;
}

export function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
