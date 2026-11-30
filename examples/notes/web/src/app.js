import { api } from './api.js';
import { noteItem, summaryText } from './render.js';

let filter = 'all';
const $ = (id) => document.getElementById(id);

async function refresh() {
  const { notes, summary } = await api.notes(filter);
  $('notes').replaceChildren(...notes.map(noteItem));
  $('summary').textContent = summaryText(summary);
}

function showError(message) {
  $('error').textContent = message;
  $('error').hidden = !message;
}

$('add').addEventListener('submit', async (e) => {
  e.preventDefault();
  const r = await api.add($('text').value);
  if (r.error) return showError(r.error);
  showError('');
  $('text').value = '';
  await refresh();
});

$('notes').addEventListener('click', async (e) => {
  const li = e.target.closest('li');
  if (!li) return;
  if (e.target.matches('input[type=checkbox]')) await api.toggle(li.dataset.id);
  else if (e.target.matches('button')) await api.remove(li.dataset.id);
  else return;
  await refresh();
});

document.querySelectorAll('nav button').forEach((b) =>
  b.addEventListener('click', async () => {
    filter = b.dataset.filter;
    document.querySelectorAll('nav button').forEach((x) => x.classList.toggle('active', x === b));
    await refresh();
  }),
);

refresh();
