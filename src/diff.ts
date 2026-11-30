/**
 * What changed since the map was recorded, from `git diff`.
 *
 * The coverage map describes the code *as it was when recorded* (the base). So for a modified file
 * we need line numbers on the base side of the diff:
 *   - changed or deleted lines: the old line numbers themselves (`baseLines`)
 *   - pure insertions (nothing removed): the base line the new code follows (`insertions`); whether
 *     that spot is inside a function or at module level decides who is affected (see select.ts)
 *
 * Hunks that only touch comments, blank lines or indentation are dropped (`cosmetic`).
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

export type FileChange = {
  file: string;
  status: 'added' | 'deleted' | 'modified' | 'renamed';
  /** For a rename, the old path (the map knows the file by that name) */
  oldFile?: string;
  /** Base-side lines changed or deleted */
  baseLines: number[];
  /** Pure insertions: new code was added after these base lines (0 = top of file) */
  insertions: number[];
  /** Base-side text of the changed lines (for CSS rules) */
  baseText: Record<number, string>;
  /** Number of hunks dropped because they only touched comments, blank lines or indentation */
  cosmetic: number;
  /** Only the file mode changed (chmod): no content change */
  modeOnly?: boolean;
  /** New-side text of every non-cosmetic hunk (for CSS rules: a new selector or brace) */
  addedText: string[];
  /** A hunk adds or removes braces: code moved in or out of a function or rule, so line-level reasoning doesn't hold */
  restructured: boolean;
  /** The changed JavaScript file no longer parses: everything that loads it breaks */
  unparseable?: boolean;
};

/** Does a JavaScript file still parse? (node --check: ESM or CommonJS as Node would load it) */
export function parses(file: string): boolean {
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/**
 * Brace depth through some lines, outside strings and comments: where it ends, and the lowest it gets.
 * A negative low point means the text closes a block opened before it (it leaves a function or rule).
 */
export function braceShape(lines: string[], css: boolean): { end: number; low: number } {
  let depth = 0;
  let low = 0;
  for (const line of lines) {
    for (const c of codeOf(line, css).replace(/(['"`])(?:\\.|(?!\1).)*\1/g, '')) {
      if (c === '{') depth++;
      else if (c === '}') low = Math.min(low, --depth);
    }
  }
  return { end: depth, low };
}

/** Does an edit move code in or out of a block (closes something opened before it, or leaves something open)? */
export function restructures(removed: string[], added: string[], css: boolean): boolean {
  const a = braceShape(removed, css);
  const b = braceShape(added, css);
  return a.end !== b.end || a.low !== b.low;
}

type Hunk = { oldStart: number; oldCount: number; removed: string[]; added: string[] };

const CODE = /\.(m?[jt]sx?|cjs|css)$/;

/**
 * A line with comments, indentation and trailing space removed, for spotting comment-only edits.
 * Careful, because a wrong "it's only a comment" skips tests:
 *   - quotes are tracked, so `//` or `/*` inside a string is text
 *   - `//` is a comment only at the start of a line or after `;` `{` `}` `)` `,` `]` and a space:
 *     inside a multi-line template (HTML), `Price // each` is text, and stays
 */
export function codeOf(line: string, css: boolean): string {
  let out = '';
  let quote = '';
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      out += c;
      if (c === '\\') out += line[++i] ?? '';
      else if (c === quote) quote = '';
      continue;
    }
    if (c === '/' && line[i + 1] === '*') {
      const close = line.indexOf('*/', i + 2);
      if (close >= 0) {
        i = close + 1;
        continue;
      }
    }
    if (!css && c === '/' && line[i + 1] === '/') {
      const before = out.trimEnd();
      if (before === '' || (/[;{}),\]]$/.test(before) && /\s$/.test(out))) break;
    }
    if (!css && (c === '"' || c === "'" || c === '`')) quote = c;
    out += c;
  }
  return out.trim();
}

function isCosmetic(h: Hunk, file: string): boolean {
  if (!CODE.test(file)) return false;
  const css = file.endsWith('.css');
  const strip = (lines: string[]) => lines.map((l) => codeOf(l, css)).filter(Boolean);
  const a = strip(h.removed);
  const b = strip(h.added);
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

/** Undo git's C-style quoting of unusual paths: "a/caf\303\251.js" */
export function unquote(p: string): string {
  if (!p.startsWith('"')) return p;
  const bytes: number[] = [];
  const body = p.slice(1, -1);
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c !== '\\') {
      bytes.push(...Buffer.from(c, 'utf8'));
      continue;
    }
    const n = body[++i];
    if (/[0-7]/.test(n)) {
      bytes.push(parseInt(body.slice(i, i + 3), 8));
      i += 2;
    } else bytes.push(({ n: 10, t: 9, '"': 34, '\\': 92 } as Record<string, number>)[n] ?? n.charCodeAt(0));
  }
  return Buffer.from(bytes).toString('utf8');
}

const stripPrefix = (p: string) => unquote(p.replace(/\t$/, '')).replace(/^[ab]\//, '');

/** Parse `git diff -U0 --find-renames` output. Exported for tests. */
export function parseDiff(diff: string): FileChange[] {
  const changes: (FileChange & { hunks: Hunk[] })[] = [];
  let current: (FileChange & { hunks: Hunk[] }) | undefined;
  let hunk: Hunk | undefined;
  for (const line of diff.split('\n')) {
    if (line.startsWith('diff --git ')) {
      current = { file: '', status: 'modified', baseLines: [], insertions: [], baseText: {}, cosmetic: 0, addedText: [], restructured: false, hunks: [] };
      changes.push(current);
      hunk = undefined;
      // Paths come from ---/+++ or rename lines below; this line is only a fallback (ambiguous with spaces)
      const m = /^diff --git (\S+|"[^"]*") (\S+|"[^"]*")$/.exec(line);
      if (m) {
        current.oldFile = stripPrefix(m[1]);
        current.file = stripPrefix(m[2]);
      }
      continue;
    }
    if (!current) continue;
    if (hunk) {
      if (line.startsWith('-')) {
        hunk.removed.push(line.slice(1));
        continue;
      }
      if (line.startsWith('+')) {
        hunk.added.push(line.slice(1));
        continue;
      }
      if (line.startsWith('\\')) continue; // "\ No newline at end of file"
    }
    if (line.startsWith('old mode ')) current.modeOnly = true;
    else if (line.startsWith('Binary files ')) current.modeOnly = false;
    else if (line.startsWith('new file mode')) current.status = 'added';
    else if (line.startsWith('deleted file mode')) current.status = 'deleted';
    else if (line.startsWith('rename from ')) {
      current.status = 'renamed';
      current.oldFile = unquote(line.slice('rename from '.length));
    } else if (line.startsWith('rename to ')) current.file = unquote(line.slice('rename to '.length));
    else if (line.startsWith('--- ') && !line.startsWith('--- /dev/null')) current.oldFile = stripPrefix(line.slice(4));
    else if (line.startsWith('+++ ') && !line.startsWith('+++ /dev/null')) current.file = stripPrefix(line.slice(4));
    else if (line.startsWith('+++ /dev/null')) current.file = current.oldFile ?? current.file;
    else if (line.startsWith('@@')) {
      const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
      if (!m) continue;
      hunk = { oldStart: Number(m[1]), oldCount: m[2] === undefined ? 1 : Number(m[2]), removed: [], added: [] };
      current.hunks.push(hunk);
    }
  }
  return changes.map(({ hunks, ...c }): FileChange => {
    for (const h of hunks) {
      if (c.status === 'modified' || c.status === 'renamed') {
        if (isCosmetic(h, c.file)) {
          c.cosmetic++;
          continue;
        }
      }
      c.addedText.push(...h.added);
      const css = c.file.endsWith('.css');
      if (CODE.test(c.file) && restructures(h.removed, h.added, css)) c.restructured = true;
      if (h.oldCount > 0) {
        h.removed.forEach((text: string, i: number) => {
          c.baseLines.push(h.oldStart + i);
          c.baseText[h.oldStart + i] = text;
        });
      } else c.insertions.push(h.oldStart); // inserted after base line oldStart (0 = before line 1)
    }
    if (c.status !== 'renamed') delete c.oldFile;
    if (hunks.length || !c.modeOnly) delete c.modeOnly; // a binary file or real hunks: content changed
    c.baseLines = [...new Set(c.baseLines)].sort((a, b) => a - b);
    c.insertions = [...new Set(c.insertions)].sort((a, b) => a - b);
    return c;
  });
}

// Pin everything a user's git config could change about the output: path prefixes (diff.noprefix,
// diff.mnemonicPrefix), quoting, external diff tools and textconv filters
const git = (cwd: string, args: string[]) =>
  execFileSync('git', ['-c', 'core.quotepath=off', '-c', 'diff.noprefix=false', '-c', 'diff.mnemonicPrefix=false', ...args], { cwd, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 });

/**
 * Everything that differs between `base` and the working tree, including uncommitted and new files.
 * Paths are relative to `cwd`, so a project in a subfolder of a bigger repo (a monorepo) works.
 */
export function changesSince(base: string, cwd = process.cwd()): FileChange[] {
  const tracked = parseDiff(git(cwd, ['diff', '-U0', '--no-color', '--no-ext-diff', '--no-textconv', '--src-prefix=a/', '--dst-prefix=b/', '--find-renames', '--relative', base, '--', '.']));
  const untracked = git(cwd, ['ls-files', '--others', '--exclude-standard', '--', '.'])
    .split('\n')
    .filter(Boolean)
    .map((file): FileChange => ({ file, status: 'added', baseLines: [], insertions: [], baseText: {}, cosmetic: 0, addedText: [], restructured: false }));
  const all = [...tracked, ...untracked];
  for (const c of all) {
    if (c.status !== 'deleted' && /\.(m?js|cjs)$/.test(c.file) && existsSync(path.join(cwd, c.file)) && !parses(path.join(cwd, c.file))) c.unparseable = true;
  }
  return all;
}

/** Uncommitted changes (tracked or new files) under `cwd`. */
export function dirtyFiles(cwd = process.cwd()): string[] {
  return git(cwd, ['status', '--porcelain', '--untracked-files=all', '--', '.'])
    .split('\n')
    .filter(Boolean)
    .map((l) => l.slice(3));
}
