// What lint rules over a tree share: the tree (LintRoot: a linted file's path in it, every `.ts` file there), the
// parser the scanners were written against, and the little of oxlint's plugin API they use (ESLint's, v9).
import { readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { parseAst } from 'vite';
import type { ParseTypeScript } from './architecture.scan.ts';

/** The oxc parser as vite exposes it, which the scanners were written against (oxlint's own AST links each node to its parent). */
export const parse : ParseTypeScript = parseAst;

/** The tree a plugin lints (a game's folder, or the engine): a linted file's path in it, and every `.ts` file there. */
export class LintRoot {
    readonly #folder : string;
    #files : Set<string> | null = null;

    constructor(folder : string) {
        this.#folder = folder;
    }

    /** A `.ts` file's path in the tree (`sim/game/bubu/Bubu.ts`), or null for any other file. */
    pathIn(filename : string) : string | null {
        const path = relative(this.#folder, filename).split(sep).join('/');
        return path.startsWith('../') || path.startsWith('/') || !path.endsWith('.ts') ? null : path;
    }

    /** Every `.ts` path in the tree on disk (not node_modules, nor a folder starting with a dot), read once per run, and `file` if given (one being written may not be on disk yet). */
    files(file : string | null = null) : ReadonlySet<string> {
        if (this.#files === null) {
            const found = new Set<string>();
            const visit = (folder : string) : void => {
                for (const entry of readdirSync(join(this.#folder, folder), { withFileTypes: true })) {
                    const path = folder === '' ? entry.name : `${folder}/${entry.name}`;
                    if (entry.isDirectory()) {
                        if (entry.name !== 'node_modules' && !entry.name.startsWith('.')) visit(path);
                    } else if (entry.name.endsWith('.ts')) {
                        found.add(path);
                    }
                }
            };
            visit('');
            this.#files = found;
        }
        return file === null || this.#files.has(file) ? this.#files : new Set(this.#files).add(file);
    }
}

/** What a rule reads of oxlint's context (ESLint's `RuleContext`). */
export interface Context {
    readonly filename : string;
    readonly sourceCode : { readonly text : string };
    report(descriptor : { message : string; loc : { start : { line : number; column : number }; end : { line : number; column : number } } }) : void;
}

/** A lint rule: ESLint's shape, whose `create` runs once a file, its work done as the file's Program is visited. */
export interface LintRule {
    readonly meta : { readonly type : 'problem'; readonly docs : { readonly description : string } };
    create(context : Context) : { Program() : void };
}

/** A finding at a line (1-based). */
export interface AtLine {
    readonly line : number;
    readonly message : string;
}

/**
 * A rule that reports, over a whole line, what `find` finds in a file of the tree (its path there and its text).
 * Several rules that share one scan pass it the same `find`; it runs once a file, whichever asks first.
 */
export function lineRule(root : LintRoot, description : string, find : (file : string, source : string) => readonly AtLine[]) : LintRule {
    return {
        meta: { type: 'problem', docs: { description } },
        create(context : Context) {
            return {
                Program() : void {
                    const file = root.pathIn(context.filename);
                    if (file === null) return;
                    const source = context.sourceCode.text;
                    const lines = source.split('\n');
                    for (const { line, message } of find(file, source)) {
                        const at = Math.min(Math.max(line, 1), lines.length);
                        context.report({ message, loc: { start: { line: at, column: 0 }, end: { line: at, column: lines[at - 1].length } } });
                    }
                },
            };
        },
    };
}

/** One scan a file shared by several rules: the last file's results, kept while the same file is asked about. */
export function oncePerFile<T>(scan : (file : string, source : string) => T) : (file : string, source : string) => T {
    let lastFile = '';
    let lastSource = '';
    let last : T | null = null;
    return (file : string, source : string) : T => {
        if (last === null || file !== lastFile || source !== lastSource) {
            last = scan(file, source);
            lastFile = file;
            lastSource = source;
        }
        return last;
    };
}
