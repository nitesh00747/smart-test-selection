import { getBook } from './catalog.js';

const carts = new Map(); // username -> Map(bookId -> qty)

function cartOf(username) {
  if (!carts.has(username)) carts.set(username, new Map());
  return carts.get(username);
}

export function addItem(username, bookId, qty = 1) {
  if (!getBook(bookId)) return { error: 'No such book.' };
  const cart = cartOf(username);
  cart.set(bookId, Math.min(10, (cart.get(bookId) ?? 0) + qty));
  return { ok: true };
}

export function setQuantity(username, bookId, qty) {
  const cart = cartOf(username);
  if (qty <= 0) cart.delete(bookId);
  else cart.set(bookId, Math.min(10, qty));
  return { ok: true };
}

export function lines(username) {
  return [...cartOf(username)].map(([bookId, qty]) => ({ book: getBook(bookId), qty }));
}

export function clear(username) {
  carts.delete(username);
}
