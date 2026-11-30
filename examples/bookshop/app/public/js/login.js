import { api } from './api.js';

export function renderLogin(view, { onLogin }) {
  view.innerHTML = `
    <div class="card" style="max-width:340px;margin:40px auto">
      <h1>Log in</h1>
      <p class="error hidden" role="alert" data-test="login-error"></p>
      <form data-test="login-form">
        <label>Username <input name="username" data-test="username" autocomplete="username"></label><br><br>
        <label>Password <input name="password" type="password" data-test="password" autocomplete="current-password"></label><br><br>
        <button class="primary" type="submit" data-test="login-button">Log in</button>
      </form>
    </div>`;
  view.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = new FormData(e.target);
    const r = await api('/api/login', { method: 'POST', body: { username: form.get('username'), password: form.get('password') } });
    if (r.error) {
      const box = view.querySelector('[data-test="login-error"]');
      box.textContent = r.error;
      box.classList.remove('hidden');
      return;
    }
    onLogin(r.name);
  });
}
