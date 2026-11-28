import { randomBytes } from 'node:crypto';
import { clear, lines } from './cart.js';
import { quote } from './pricing.js';

const orders = new Map();

export function placeOrder(username, code) {
  const items = lines(username);
  if (items.length === 0) return { error: 'Your cart is empty.' };
  const priced = quote(items, code);
  if (priced.error) return priced;
  const id = `ORD-${randomBytes(3).toString('hex').toUpperCase()}`;
  orders.set(id, { id, username, items, ...priced });
  clear(username);
  return { id, total: priced.total };
}

export function getOrder(username, id) {
  const order = orders.get(id);
  return order && order.username === username ? order : undefined;
}
