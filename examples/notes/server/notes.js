// Notes, kept in memory per list (every test uses its own list, so tests can run in parallel).
const lists = new Map(); // listId -> Map(noteId -> note)
let nextId = 1;

const listOf = (list) => {
  if (!lists.has(list)) lists.set(list, new Map());
  return lists.get(list);
};

export function allNotes(list, filter = 'all') {
  const notes = [...listOf(list).values()];
  if (filter === 'active') return notes.filter((n) => !n.done);
  if (filter === 'done') return notes.filter((n) => n.done);
  return notes;
}

export function addNote(list, text) {
  const clean = String(text ?? '').trim();
  if (!clean) return { error: 'Note text is required.' };
  if (clean.length > 140) return { error: 'Keep notes under 140 characters.' };
  const note = { id: String(nextId++), text: clean, done: false, created: Date.now() };
  listOf(list).set(note.id, note);
  return { note };
}

export function toggleNote(list, id) {
  const note = listOf(list).get(id);
  if (!note) return { error: 'No such note.' };
  note.done = !note.done;
  return { note };
}

export function deleteNote(list, id) {
  return listOf(list).delete(id) ? { ok: true } : { error: 'No such note.' };
}

export function summary(list) {
  const notes = allNotes(list);
  const done = notes.filter((n) => n.done).length;
  return { total: notes.length, done, left: notes.length - done };
}
