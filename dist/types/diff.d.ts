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
export declare function parses(file: string): boolean;
/**
 * Brace depth through some lines, outside strings and comments: where it ends, and the lowest it gets.
 * A negative low point means the text closes a block opened before it (it leaves a function or rule).
 */
export declare function braceShape(lines: string[], css: boolean): {
    end: number;
    low: number;
};
/** Does an edit move code in or out of a block (closes something opened before it, or leaves something open)? */
export declare function restructures(removed: string[], added: string[], css: boolean): boolean;
/**
 * A line with comments, indentation and trailing space removed, for spotting comment-only edits.
 * Careful, because a wrong "it's only a comment" skips tests:
 *   - quotes are tracked, so `//` or `/*` inside a string is text
 *   - `//` is a comment only at the start of a line or after `;` `{` `}` `)` `,` `]` and a space:
 *     inside a multi-line template (HTML), `Price // each` is text, and stays
 */
export declare function codeOf(line: string, css: boolean): string;
/** Undo git's C-style quoting of unusual paths: "a/caf\303\251.js" */
export declare function unquote(p: string): string;
/** Parse `git diff -U0 --find-renames` output. Exported for tests. */
export declare function parseDiff(diff: string): FileChange[];
/**
 * Everything that differs between `base` and the working tree, including uncommitted and new files.
 * Paths are relative to `cwd`, so a project in a subfolder of a bigger repo (a monorepo) works.
 */
export declare function changesSince(base: string, cwd?: string): FileChange[];
/** Uncommitted changes (tracked or new files) under `cwd`. */
export declare function dirtyFiles(cwd?: string): string[];
