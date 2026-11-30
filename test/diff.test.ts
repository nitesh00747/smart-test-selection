import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { braceShape, changesSince, restructures, codeOf, dirtyFiles, parseDiff, unquote } from '../src/diff.ts';

const head = (file: string) => [`diff --git a/${file} b/${file}`, 'index 1..2 100644', `--- a/${file}`, `+++ b/${file}`];

test('modified lines are reported on the base side, with their text', () => {
  const [c] = parseDiff([...head('x.js'), '@@ -3,2 +3 @@', '-a', '-b', '+c', '@@ -10 +9,0 @@', '-gone'].join('\n'));
  assert.deepEqual([c.baseLines, c.insertions, c.baseText[10]], [[3, 4, 10], [], 'gone']);
});

test('a pure insertion is recorded as "after base line N"', () => {
  assert.deepEqual(parseDiff([...head('x.js'), '@@ -5,0 +6,2 @@', '+new1', '+new2'].join('\n'))[0].insertions, [5]);
  assert.deepEqual(parseDiff([...head('x.js'), '@@ -0,0 +1 @@', '+top'].join('\n'))[0].insertions, [0]);
});

test('comment, blank-line and indentation-only hunks are dropped', () => {
  const [c] = parseDiff([...head('x.js'), '@@ -3 +3 @@', '-const a = 1; // old note', '+  const a = 1;   // new note', '@@ -8,0 +9,2 @@', '+', '+// a new comment', '@@ -20 +21 @@', '-x = 1', '+x = 2'].join('\n'));
  assert.deepEqual([c.baseLines, c.insertions, c.cosmetic], [[20], [], 2]);
});

test('`//` and `/* */` inside strings, URLs or template text are not comments', () => {
  assert.equal(codeOf("  return 'a /* b */ c';", false), "return 'a /* b */ c';");
  assert.equal(codeOf('    <p>Price // each</p>', false), '<p>Price // each</p>', 'inside a multi-line template: text');
  assert.equal(codeOf('  x(); // note', false), 'x();');
  assert.equal(codeOf('  // whole-line note', false), '');
  assert.equal(codeOf('a { color: red; } /* note */', true), 'a { color: red; }');
  assert.equal(codeOf(`const u = 'http://a'; // note`, false), `const u = 'http://a';`);
  assert.equal(codeOf('<a href="https://x.example">', false), '<a href="https://x.example">');
  const [c] = parseDiff([...head('v.js'), '@@ -4 +4 @@', '-  <a href="https://a.example">', '+  <a href="https://b.example">'].join('\n'));
  assert.deepEqual(c.baseLines, [4], 'a URL change is a real change');
});

test('new, deleted and renamed files', () => {
  const diff = [
    'diff --git a/n.js b/n.js', 'new file mode 100644', '--- /dev/null', '+++ b/n.js', '@@ -0,0 +1 @@', '+x',
    'diff --git a/d.js b/d.js', 'deleted file mode 100644', '--- a/d.js', '+++ /dev/null', '@@ -1 +0,0 @@', '-x',
    'diff --git a/old.js b/new.js', 'similarity index 100%', 'rename from old.js', 'rename to new.js',
  ].join('\n');
  const [n, d, r] = parseDiff(diff);
  assert.deepEqual([n.status, n.file], ['added', 'n.js']);
  assert.deepEqual([d.status, d.file], ['deleted', 'd.js']);
  assert.deepEqual([r.status, r.oldFile, r.file], ['renamed', 'old.js', 'new.js']);
});

test('quoted paths (unusual characters) are decoded', () => {
  assert.equal(unquote('"a/caf\\303\\251 \\"x\\".js"'), 'a/café "x".js');
  const [c] = parseDiff(['diff --git "a/my \\"q\\".js" "b/my \\"q\\".js"', '--- "a/my \\"q\\".js"', '+++ "b/my \\"q\\".js"', '@@ -1 +1 @@', '-a', '+b'].join('\n'));
  assert.equal(c.file, 'my "q".js');
});

function repo() {
  const dir = mkdtempSync(path.join(tmpdir(), 'tia-git-'));
  const git = (...a: string[]) => execFileSync('git', a, { cwd: dir, encoding: 'utf8' });
  git('init', '-q');
  git('config', 'user.email', 't@example.com');
  git('config', 'user.name', 't');
  return { dir, git };
}

test('changesSince sees committed, uncommitted, renamed and untracked changes', () => {
  const { dir, git } = repo();
  writeFileSync(path.join(dir, 'a.js'), 'one\ntwo\nthree\n');
  writeFileSync(path.join(dir, 'b.js'), 'x\ny\nz\nw\n');
  git('add', '-A');
  git('commit', '-qm', 'base');
  const base = git('rev-parse', 'HEAD').trim();
  writeFileSync(path.join(dir, 'a.js'), 'one\nTWO\nthree\n');
  git('commit', '-qam', 'change a');
  renameSync(path.join(dir, 'b.js'), path.join(dir, 'c.js'));
  git('add', '-A');
  writeFileSync(path.join(dir, 'u.js'), 'untracked\n');

  const changes = changesSince(base, dir);
  assert.deepEqual(changes.find((c) => c.file === 'a.js')?.baseLines, [2]);
  assert.deepEqual(changes.find((c) => c.file === 'c.js')?.oldFile, 'b.js');
  assert.equal(changes.find((c) => c.file === 'u.js')?.status, 'added');
  assert.ok(dirtyFiles(dir).length > 0);
  rmSync(dir, { recursive: true, force: true });
});

test('finding 11: a project in a subfolder of a bigger repo gets paths relative to itself', () => {
  const { dir, git } = repo();
  mkdirSync(path.join(dir, 'packages', 'shop', 'app'), { recursive: true });
  writeFileSync(path.join(dir, 'packages', 'shop', 'app', 'x.js'), 'a\nb\n');
  writeFileSync(path.join(dir, 'other.js'), '1\n');
  git('add', '-A');
  git('commit', '-qm', 'base');
  const base = git('rev-parse', 'HEAD').trim();
  writeFileSync(path.join(dir, 'packages', 'shop', 'app', 'x.js'), 'a\nB\n');
  writeFileSync(path.join(dir, 'other.js'), '2\n');
  const changes = changesSince(base, path.join(dir, 'packages', 'shop'));
  assert.deepEqual(changes.map((c) => c.file), ['app/x.js'], 'only this project, relative to it');
  rmSync(dir, { recursive: true, force: true });
});

test('mode-only vs binary changes', () => {
  const [m] = parseDiff(['diff --git a/x.sh b/x.sh', 'old mode 100644', 'new mode 100755'].join('\n'));
  assert.equal(m.modeOnly, true);
  const [b] = parseDiff(['diff --git a/logo.png b/logo.png', 'index 1..2 100644', 'Binary files a/logo.png and b/logo.png differ'].join('\n'));
  assert.deepEqual([b.file, b.modeOnly, b.baseLines], ['logo.png', undefined, []], 'a binary change is a content change');
});

test('second review 2: edits that move code in or out of a block are flagged', () => {
  assert.deepEqual(braceShape(['function a() {', "  return '{';", '  // }'], false), { end: 1, low: 0 });
  assert.equal(restructures(['  x();'], ['  x(); }', 'boom();', 'function y() {'], false), true, 'splits a function: balanced, but closes the outer block');
  assert.equal(restructures(['  x();'], ['  x(); }', 'boom();'], false), true);
  assert.equal(restructures(['  if (a) {'], ['  if (a && b) {'], false), false, 'an ordinary edit');
  assert.equal(restructures([], ['  if (x) {', '    y();', '  }'], false), false, 'a whole new block inside a function');
  assert.equal(restructures(['  color: red;'], ['  color: red; } .card { display: none;'], true), true);
  const [d] = parseDiff([...head('x.js'), '@@ -5 +5,3 @@', '-  x();', '+  x(); }', '+boom();', '+function y() {'].join('\n'));
  assert.equal(d.restructured, true);
  assert.deepEqual(d.addedText, ['  x(); }', 'boom();', 'function y() {']);
});

test("second review 3: the user's git config can't change the paths", () => {
  const { dir, git } = repo();
  writeFileSync(path.join(dir, 'a.js'), 'one\n');
  git('add', '-A');
  git('commit', '-qm', 'base');
  const base = git('rev-parse', 'HEAD').trim();
  git('config', 'diff.mnemonicPrefix', 'true');
  writeFileSync(path.join(dir, 'a.js'), 'two\n');
  assert.deepEqual(changesSince(base, dir).map((c) => c.file), ['a.js']);
  git('config', 'diff.mnemonicPrefix', 'false');
  git('config', 'diff.noprefix', 'true');
  assert.deepEqual(changesSince(base, dir).map((c) => c.file), ['a.js']);
  rmSync(dir, { recursive: true, force: true });
});

test('review: changesSince flags JavaScript that no longer parses', () => {
  const { dir, git } = repo();
  writeFileSync(path.join(dir, 'ok.mjs'), 'export const a = 1;\n');
  writeFileSync(path.join(dir, 'bad.mjs'), 'export const b = 1;\n');
  git('add', '-A');
  git('commit', '-qm', 'base');
  const base = git('rev-parse', 'HEAD').trim();
  writeFileSync(path.join(dir, 'ok.mjs'), 'export const a = 2;\n');
  writeFileSync(path.join(dir, 'bad.mjs'), "export const b = { '&': !'x' ;\n");
  const changes = changesSince(base, dir);
  assert.equal(changes.find((c) => c.file === 'ok.mjs')?.unparseable, undefined);
  assert.equal(changes.find((c) => c.file === 'bad.mjs')?.unparseable, true);
  rmSync(dir, { recursive: true, force: true });
});
