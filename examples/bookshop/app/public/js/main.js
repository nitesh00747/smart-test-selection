import { api } from './api.js';
import { renderBook } from './book.js';
import { renderCart } from './cart.js';
import { renderCatalog } from './catalog.js';
import { renderCheckout, renderOrder } from './checkout.js';
import { renderLogin } from './login.js';

const view = document.getElementById('view');
const navigate = (hash) => {
  location.hash = hash;
};

async function route() {
  const me = await api('/api/me');
  document.querySelector('[data-test="signed-in-as"]').textContent = me.error ? '' : me.name;
  const hash = location.hash || '#/books';
  if (me.error && hash !== '#/books' && !hash.startsWith('#/books/')) {
    return renderLogin(view, { onLogin: () => (hash === '#/login' ? navigate('#/books') : route()) });
  }
  let m;
  if (hash === '#/login') return renderLogin(view, { onLogin: () => navigate('#/books') });
  if (hash === '#/books') return renderCatalog(view);
  if ((m = /^#\/books\/(\w+)$/.exec(hash))) return renderBook(view, m[1]);
  if (hash === '#/cart') return renderCart(view);
  if (hash === '#/checkout') return renderCheckout(view, { navigate });
  if ((m = /^#\/orders\/([\w-]+)$/.exec(hash))) return renderOrder(view, m[1]);
  view.innerHTML = '<p data-test="not-found">Page not found.</p>';
}

window.addEventListener('hashchange', route);
route();
