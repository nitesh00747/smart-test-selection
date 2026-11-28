const reviews = new Map(); // bookId -> [{ by, rating, text }]

export function listReviews(bookId) {
  return reviews.get(bookId) ?? [];
}

export function addReview(bookId, by, rating, text) {
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return { error: 'Rating must be 1 to 5 stars.' };
  if (typeof text !== 'string' || text.trim().length < 10) return { error: 'Please write at least 10 characters.' };
  const list = reviews.get(bookId) ?? [];
  list.push({ by, rating, text: text.trim() });
  reviews.set(bookId, list);
  return { ok: true };
}

export function averageRating(bookId) {
  const list = listReviews(bookId);
  if (list.length === 0) return null;
  return Math.round((list.reduce((s, r) => s + r.rating, 0) / list.length) * 10) / 10;
}
