// Prices are handled in cents to avoid floating point surprises.
const TAX_RATE = 0.08;
const FREE_SHIPPING_FROM = 5000;
const SHIPPING = 499;

const DISCOUNTS = {
  SAVE10: { describe: '10% off', apply: (subtotal) => Math.round(subtotal * 0.1) },
  BOOKWORM: { describe: '$5 off orders over $30', apply: (subtotal) => (subtotal >= 3000 ? 500 : 0) },
};

export function quote(lines, code) {
  const subtotal = lines.reduce((sum, l) => sum + Math.round(l.book.price * 100) * l.qty, 0);
  let discount = 0;
  let discountNote;
  if (code) {
    const d = DISCOUNTS[code.toUpperCase()];
    if (!d) return { error: `Unknown discount code ${code}.` };
    discount = d.apply(subtotal);
    discountNote = d.describe;
  }
  const afterDiscount = subtotal - discount;
  const shipping = afterDiscount === 0 || afterDiscount >= FREE_SHIPPING_FROM ? 0 : SHIPPING;
  const tax = Math.round(afterDiscount * TAX_RATE);
  return { subtotal, discount, discountNote, shipping, tax, total: afterDiscount + shipping + tax };
}
