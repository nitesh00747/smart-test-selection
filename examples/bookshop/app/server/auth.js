import { randomBytes } from 'node:crypto';

const users = new Map([
  ['reader', { username: 'reader', password: 'books123', name: 'Riley Reader' }],
  ['critic', { username: 'critic', password: 'books123', name: 'Casey Critic' }],
]);
const sessions = new Map();

export function login(username, password) {
  const user = users.get(username);
  if (!user || user.password !== password) {
    return { error: 'Wrong username or password.' };
  }
  const token = randomBytes(12).toString('hex');
  sessions.set(token, user.username);
  return { token, name: user.name };
}

export function userFor(token) {
  const username = token && sessions.get(token);
  return username ? users.get(username) : undefined;
}

export function logout(token) {
  sessions.delete(token);
}
