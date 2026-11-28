import { readFileSync } from 'node:fs';

// Loaded once at startup, so no single test "covers" this file: a change to it affects everything.
const books = JSON.parse(readFileSync(new URL('../data/books.json', import.meta.url), 'utf8'));

export function listBooks({ q = '', genre = '' } = {}) {
  const needle = q.trim().toLowerCase();
  return books.filter((b) => {
    if (genre && b.genre !== genre) return false;
    if (!needle) return true;
    return b.title.toLowerCase().includes(needle) || b.author.toLowerCase().includes(needle);
  });
}

export function getBook(id) {
  return books.find((b) => b.id === id);
}

export function genres() {
  return [...new Set(books.map((b) => b.genre))].sort();
}
