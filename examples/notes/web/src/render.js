export function summaryText({ total, left }) {
  if (total === 0) return 'No notes yet.';
  if (left === 0) return 'All done!';
  return `${left} of ${total} left`;
}

export function noteItem(note) {
  const li = document.createElement('li');
  li.dataset.id = note.id;
  if (note.done) li.classList.add('done');
  li.innerHTML = `
    <input type="checkbox" aria-label="Done" ${note.done ? 'checked' : ''} />
    <span></span>
    <button aria-label="Delete">✕</button>`;
  li.querySelector('span').textContent = note.text;
  return li;
}
