/**
 * Who imports what in a tree of TypeScript (a game's folder, or the engine), read straight from the source text.
 *
 * Used by the layers lint (layerRules.ts) to hold the layering, by the dialect scanner to follow imports, and by a
 * game's own whole-tree checks (its import loops). It imports nothing and uses only erasable TypeScript, so Node can
 * load it as it is.
 *
 * Paths are relative to the tree's root (`sim/game/world/GameWorld.ts`). An import is resolved to one of:
 * - a file in the tree: `sim/util/Signal.ts` (left as written, minus any `?query`, if no `.ts` file answers it),
 * - `engine:<path>.ts` for the engine as a game imports it (`apparatus/<path>`), or for a relative import in a file
 *   that is itself `engine:`,
 * - `outside:<path>` for anything that leaves the tree: `outside:../shared/pwa`,
 * - `package:<name>` for a bare package name: `package:lit-html`, `package:node:fs`.
 *
 * A game's path aliases (`@sim/…`, as its tsconfig and Vite define them) are passed in where it resolves.
 */

/** How the import was written. */
export type ImportKind = 'import' | 'export' | 'side-effect' | 'dynamic' | 'mock';

/** One specifier found in a file's source. */
export interface ImportRef {
    readonly specifier: string;
    readonly kind: ImportKind;
    /** `import type`, every name marked `type`, `typeof import('…')`, or (when read with the parser) an import whose every name is used only as a type, which the transpiler drops. Still counts. */
    readonly typeOnly: boolean;
    /** 1-based. */
    readonly line: number;
}

/** One import, resolved. */
export interface ResolvedImport extends ImportRef {
    /** The importing file. */
    readonly from: string;
    /** What it resolves to (see the module comment). */
    readonly to: string;
    /** False for a path in the tree that no `.ts` file answers. */
    readonly resolved: boolean;
}

/** Path aliases (`@sim/` → `sim/`), as a game's tsconfig and Vite define them: a prefix and the folder it stands for. */
export type Aliases = Readonly<Record<string, string>>;

/** No aliases (the engine has none). */
export const NO_ALIASES: Aliases = {};

const KEYWORDS_BEFORE_EXPRESSION = new Set([
    'return', 'typeof', 'instanceof', 'case', 'do', 'else', 'in', 'of', 'new',
    'delete', 'void', 'throw', 'yield', 'await',
]);
const PUNCTUATION_BEFORE_EXPRESSION = '(,=:[!&|?{};+-*%<>~^';

/**
 * The source with comments, template text and the insides of string and regex
 * literals blanked to spaces (newlines kept, so offsets and lines still line
 * up), plus each string literal's value by the offset of its opening quote.
 */
export function maskSource(source: string): { code: string; strings: Map<number, string> } {
    const out = source.split('');
    const strings = new Map<number, string>();
    const n = source.length;
    let i = 0;
    let lastSignificant = '';
    let lastWord = '';

    const blank = (from: number, to: number) => {
        for (let k = from; k < to; k++) if (out[k] !== '\n' && out[k] !== '\r') out[k] = ' ';
    };

    const isWordChar = (c: string) => /[\w$]/.test(c);

    const regexMayStartHere = () =>
        lastSignificant === '' ||
        PUNCTUATION_BEFORE_EXPRESSION.includes(lastSignificant) ||
        (isWordChar(lastSignificant) && KEYWORDS_BEFORE_EXPRESSION.has(lastWord));

    /** Code until the end, or until the `}` closing a template's `${`. */
    const code = (inTemplateExpression: boolean): void => {
        let depth = 0;
        while (i < n) {
            const c = source[i];
            const next = source[i + 1];
            if (c === '/' && next === '/') {
                const end = source.indexOf('\n', i);
                const stop = end < 0 ? n : end;
                blank(i, stop);
                i = stop;
            } else if (c === '/' && next === '*') {
                const end = source.indexOf('*/', i + 2);
                const stop = end < 0 ? n : end + 2;
                blank(i, stop);
                i = stop;
            } else if (c === "'" || c === '"') {
                const start = i;
                let value = '';
                i++;
                while (i < n && source[i] !== c && source[i] !== '\n') {
                    if (source[i] === '\\' && i + 1 < n) {
                        value += source[i + 1];
                        i += 2;
                    } else {
                        value += source[i++];
                    }
                }
                blank(start + 1, i);
                strings.set(start, value);
                i++;
                lastSignificant = c;
                lastWord = '';
            } else if (c === '`') {
                i++;
                template();
                lastSignificant = '`';
                lastWord = '';
            } else if (c === '/' && regexMayStartHere()) {
                const start = i;
                i++;
                let inClass = false;
                while (i < n && source[i] !== '\n') {
                    const r = source[i];
                    if (r === '\\') i += 2;
                    else if (r === '[') { inClass = true; i++; }
                    else if (r === ']') { inClass = false; i++; }
                    else if (r === '/' && !inClass) break;
                    else i++;
                }
                blank(start + 1, i);
                i++;
                while (i < n && /[a-z]/i.test(source[i])) i++;
                lastSignificant = '/';
                lastWord = '';
            } else {
                if (c === '{') depth++;
                if (c === '}') {
                    if (inTemplateExpression && depth === 0) {
                        i++;
                        return;
                    }
                    depth--;
                }
                if (isWordChar(c)) {
                    let end = i;
                    while (end < n && isWordChar(source[end])) end++;
                    lastWord = source.slice(i, end);
                    lastSignificant = source[end - 1];
                    i = end;
                    continue;
                }
                if (!/\s/.test(c)) {
                    lastSignificant = c;
                    lastWord = '';
                }
                i++;
            }
        }
    };

    /** Template text until its closing backtick, with `${…}` read as code. */
    const template = (): void => {
        const textFrom = () => i;
        let from = textFrom();
        while (i < n) {
            const c = source[i];
            if (c === '\\') {
                i += 2;
            } else if (c === '`') {
                blank(from, i);
                i++;
                return;
            } else if (c === '$' && source[i + 1] === '{') {
                blank(from, i);
                i += 2;
                lastSignificant = '{';
                lastWord = '';
                code(true);
                from = textFrom();
            } else {
                i++;
            }
        }
        blank(from, n);
    };

    code(false);
    return { code: out.join(''), strings };
}

// Patterns run over masked code, where a string literal is its quotes round
// blanks: `from '   '`. Group `q` is the opening quote.
const NOT_A_MEMBER = String.raw`(?<![\w$.])`;
const QUOTED = String.raw`(?<q>['"])[ ]*\k<q>`;
const PATTERNS: readonly { kind: ImportKind | 'static'; re: RegExp }[] = [
    {
        kind: 'static',
        re: new RegExp(String.raw`${NOT_A_MEMBER}(?<keyword>import|export)\s+(?<type>type\s+)?(?<clause>(?:(?!\b(?:import|export)\b)[^;:'"=()])*?)\s*\bfrom\s*${QUOTED}`, 'dg'),
    },
    { kind: 'side-effect', re: new RegExp(String.raw`${NOT_A_MEMBER}import\s*${QUOTED}`, 'dg') },
    { kind: 'dynamic', re: new RegExp(String.raw`${NOT_A_MEMBER}import\s*\(\s*${QUOTED}`, 'dg') },
    {
        kind: 'mock',
        re: new RegExp(String.raw`${NOT_A_MEMBER}vi\s*\.\s*(?:mock|doMock|unmock|doUnmock|importActual|importMock)\s*(?:<[^>]*>)?\s*\(\s*${QUOTED}`, 'dg'),
    },
];

const ALL_NAMES_TYPED = /^\{\s*(?:type\s+[\w$]+(?:\s+as\s+[\w$]+)?\s*,\s*)*type\s+[\w$]+(?:\s+as\s+[\w$]+)?\s*,?\s*\}$/;

/** The oxc parser as vite exposes it (`parseAst` from `vitest/node` or `vite`), handed in by a test, since only tests import a package. */
export type ParseTypeScript = (source: string, options: { lang: 'ts'; preserveParens: boolean }, filename: string) => object;

/** What the transpiler drops of a file's imports: see `erasedImports`. */
export interface ErasedImports {
    /** The names it binds that are used only as types, or not at all. */
    readonly names: ReadonlySet<string>;
    /** Where the specifier (its opening quote) of each `import` statement dropped whole stands. */
    readonly statements: ReadonlySet<number>;
}

interface AstNode {
    readonly type: string;
    readonly start: number;
    readonly [key: string]: unknown;
}

/** The TypeScript-only nodes that hold code that runs (`x as T`, `x!`, an enum, a namespace...): their non-type parts are walked. */
const TS_NODES_THAT_RUN = new Set([
    'TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression', 'TSTypeAssertion', 'TSInstantiationExpression',
    'TSEnumDeclaration', 'TSEnumMember', 'TSEnumBody', 'TSModuleDeclaration', 'TSModuleBlock', 'TSParameterProperty',
    'TSExportAssignment', 'TSImportEqualsDeclaration', 'TSExternalModuleReference',
]);

/**
 * The imports of a file the transpiler drops, with `verbatimModuleSyntax` off as the game's tsconfig has it:
 * a name used only as a type (or not at all) goes, and an `import` statement left with none of its names
 * goes whole, so it neither loads its module nor reads anything as the file loads. `import type` and
 * `import { type X }` are dropped as ever (their names are listed too).
 *
 * A name counts as used for a value wherever it stands outside a type, even where a local of the same
 * name shadows it, as a property's shorthand value or in an `export { }`: when in doubt the import is
 * kept, so a rule that ignores dropped imports is never looser than the transpiler.
 */
export function erasedImports(source: string, parse: ParseTypeScript, filename = 'file.ts'): ErasedImports {
    const ast = parse(source, { lang: 'ts', preserveParens: false }, filename) as AstNode;
    const imports: { node: AstNode; locals: string[] }[] = [];
    const typed = new Set<string>();
    const values = new Set<string>();
    const visit = (node: AstNode, parent: AstNode | null, key: string): void => {
        if (node.type.startsWith('TS') && !TS_NODES_THAT_RUN.has(node.type)) return;
        switch (node.type) {
            case 'ImportDeclaration': {
                const specifiers = (node.specifiers as AstNode[] | null) ?? [];
                const locals = specifiers.map((s) => (s.local as { name: string }).name);
                if (node.importKind === 'type') for (const name of locals) typed.add(name);
                for (const s of specifiers) if (s.importKind === 'type') typed.add((s.local as { name: string }).name);
                if (specifiers.length > 0) imports.push({ node, locals });
                return;
            }
            case 'Identifier': {
                const isKey = parent !== null && !parent.computed && (
                    (parent.type === 'MemberExpression' && key === 'property')
                    || ((parent.type === 'Property' && !parent.shorthand) && key === 'key')
                    || ((parent.type === 'MethodDefinition' || parent.type === 'PropertyDefinition' || parent.type === 'AccessorProperty') && key === 'key'));
                const isLabel = parent !== null && (parent.type === 'LabeledStatement' || parent.type === 'BreakStatement' || parent.type === 'ContinueStatement') && key === 'label';
                if (!isKey && !isLabel) values.add(node.name as string);
                break;
            }
        }
        for (const [childKey, child] of Object.entries(node)) {
            if (childKey === 'type' || child === null || typeof child !== 'object') continue;
            if (Array.isArray(child)) {
                for (const item of child) if (item !== null && typeof item === 'object' && typeof (item as AstNode).type === 'string') visit(item as AstNode, node, childKey);
            } else if (typeof (child as AstNode).type === 'string') {
                visit(child as AstNode, node, childKey);
            }
        }
    };
    visit(ast, null, '');
    const names = new Set<string>();
    const statements = new Set<number>();
    for (const { node, locals } of imports) {
        const dropped = locals.filter((name) => typed.has(name) || !values.has(name));
        for (const name of dropped) names.add(name);
        if (dropped.length === locals.length) statements.add((node.source as AstNode).start);
    }
    return { names, statements };
}

/**
 * Every import-like specifier in a file's source, in order. Given what the transpiler drops of it
 * (`erasedImports`), an `import` statement it drops whole is marked `typeOnly` as `import type` is.
 */
export function extractSpecifiers(source: string, erased?: ErasedImports): ImportRef[] {
    const { code, strings } = maskSource(source);
    const found = new Map<number, ImportRef>();
    const lineStarts = [0];
    for (let k = 0; k < code.length; k++) if (code.charCodeAt(k) === 10) lineStarts.push(k + 1);
    const lineAt = (offset: number) => {
        let lo = 0;
        let hi = lineStarts.length - 1;
        while (lo < hi) {
            const mid = (lo + hi + 1) >> 1;
            if (lineStarts[mid] <= offset) lo = mid;
            else hi = mid - 1;
        }
        return lo + 1;
    };
    for (const { kind, re } of PATTERNS) {
        re.lastIndex = 0;
        for (let m = re.exec(code); m; m = re.exec(code)) {
            const quoteAt = m.indices!.groups!.q![0];
            const specifier = strings.get(quoteAt);
            if (specifier === undefined || found.has(quoteAt)) continue;
            let refKind: ImportKind;
            let typeOnly = false;
            if (kind === 'static') {
                const groups = m.groups!;
                refKind = groups.keyword === 'export' ? 'export' : 'import';
                typeOnly = !!groups.type || ALL_NAMES_TYPED.test(groups.clause.trim()) || (refKind === 'import' && erased !== undefined && erased.statements.has(quoteAt));
            } else {
                refKind = kind;
                if (kind === 'dynamic') typeOnly = /\btypeof\s*$/.test(code.slice(Math.max(0, m.index - 20), m.index));
            }
            found.set(quoteAt, { specifier, kind: refKind, typeOnly, line: lineAt(quoteAt) });
        }
    }
    return [...found.entries()].sort((a, b) => a[0] - b[0]).map(([, ref]) => ref);
}

/** One statement that passes on names another module declares. */
export interface ReExport {
    /** The names it exports, as an importer would write them: `*` for `export * from`, the alias for `export * as ns from`. */
    readonly names: readonly string[];
    /** The module they come from, as written. */
    readonly specifier: string;
    /**
     * `from`: `export { … } from` or `export type { … } from`; `star`: `export * from` or `export * as … from`;
     * `imported`: `export { x }` (or `export default x`) of a name the file imported.
     */
    readonly form: 'from' | 'star' | 'imported';
    /** 1-based. */
    readonly line: number;
}

/** `a`, `type a`, `a as b`, `type a as b`: the name inside the file, and the name outside it. */
function namesOf(item: string): { local: string; exported: string } | null {
    const m = /^(?:type\s+)?([\w$]+)(?:\s+as\s+([\w$]+))?$/.exec(item.trim());
    return m ? { local: m[1], exported: m[2] ?? m[1] } : null;
}

function listItems(list: string): string[] {
    return list.split(',').map((item) => item.trim()).filter((item) => item !== '');
}

/**
 * Every statement in a file's source that passes on another module's names: `export { … } from`,
 * `export type { … } from`, `export * from`, `export * as … from`, and an `export { x }` or
 * `export default x` of a name the file imported (a re-export in all but its spelling).
 * Comments, strings and templates are ignored, as for imports.
 */
export function reExportsIn(source: string): ReExport[] {
    const { code, strings } = maskSource(source);
    const lineAt = (offset: number) => code.slice(0, offset).split('\n').length;
    const found: { at: number; reExport: ReExport }[] = [];

    // What the file imports, by the name it binds: `import d, * as ns, { a, type b as c } from '…'`.
    const imported = new Map<string, string>();
    const importStatement = new RegExp(String.raw`${NOT_A_MEMBER}import\s+(?:type\s+)?(?<clause>[^;'"=()]*?)\s*\bfrom\s*${QUOTED}`, 'dg');
    for (let m = importStatement.exec(code); m; m = importStatement.exec(code)) {
        const specifier = strings.get(m.indices!.groups!.q![0]);
        if (specifier === undefined) continue;
        let clause = m.groups!.clause;
        const braces = /\{([^}]*)\}/.exec(clause);
        if (braces) {
            for (const item of listItems(braces[1])) {
                const names = namesOf(item);
                if (names) imported.set(names.exported, specifier);
            }
            clause = clause.replace(braces[0], '');
        }
        const namespace = /\*\s*as\s+([\w$]+)/.exec(clause);
        if (namespace) {
            imported.set(namespace[1], specifier);
            clause = clause.replace(namespace[0], '');
        }
        const defaultName = clause.replace(/,/g, ' ').trim();
        if (/^[\w$]+$/.test(defaultName)) imported.set(defaultName, specifier);
    }

    const fromStatement = new RegExp(String.raw`${NOT_A_MEMBER}export\s+(?:type\s+)?(?<what>\*(?:\s*as\s+(?<ns>[\w$]+))?|\{(?<list>[^}]*)\})\s*from\s*${QUOTED}`, 'dg');
    for (let m = fromStatement.exec(code); m; m = fromStatement.exec(code)) {
        const quoteAt = m.indices!.groups!.q![0];
        const specifier = strings.get(quoteAt);
        if (specifier === undefined) continue;
        const { list, ns } = m.groups!;
        const names = list === undefined
            ? [ns ?? '*']
            : listItems(list).map((item) => namesOf(item)?.exported ?? item);
        found.push({ at: m.index, reExport: { names, specifier, form: list === undefined ? 'star' : 'from', line: lineAt(quoteAt) } });
    }

    // `export { x }` with no `from`: a re-export of each name in it the file imported, by where it came from.
    const localList = /(?<![\w$.])export\s+(?:type\s+)?\{(?<list>[^}]*)\}(?!\s*from\b)/g;
    for (let m = localList.exec(code); m; m = localList.exec(code)) {
        const bySpecifier = new Map<string, string[]>();
        for (const item of listItems(m.groups!.list)) {
            const names = namesOf(item);
            const specifier = names ? imported.get(names.local) : undefined;
            if (names && specifier !== undefined) bySpecifier.set(specifier, [...(bySpecifier.get(specifier) ?? []), names.exported]);
        }
        for (const [specifier, names] of bySpecifier) found.push({ at: m.index, reExport: { names, specifier, form: 'imported', line: lineAt(m.index) } });
    }
    const defaultExport = /(?<![\w$.])export\s+default\s+(?<name>[\w$]+)\s*(?:;|$)/gm;
    for (let m = defaultExport.exec(code); m; m = defaultExport.exec(code)) {
        const specifier = imported.get(m.groups!.name);
        if (specifier !== undefined) found.push({ at: m.index, reExport: { names: ['default'], specifier, form: 'imported', line: lineAt(m.index) } });
    }

    return found.sort((a, b) => a.at - b.at).map(({ reExport }) => reExport);
}

function normalise(path: string): string {
    const parts: string[] = [];
    for (const part of path.split('/')) {
        if (part === '' || part === '.') continue;
        if (part === '..' && parts.length > 0 && parts[parts.length - 1] !== '..') parts.pop();
        else parts.push(part);
    }
    return parts.join('/');
}

/** How a game imports the engine: `apparatus/<path>`, a file at that path in the engine's package. */
const ENGINE_PACKAGE = 'apparatus/';

function packageName(specifier: string): string {
    const parts = specifier.split('/');
    return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
}

/**
 * Where a specifier written in `from` points (see the module comment).
 * `files` is every `.ts` path in the tree.
 */
export function resolveSpecifier(
    from: string,
    specifier: string,
    files: ReadonlySet<string>,
    aliases: Aliases = NO_ALIASES,
): { to: string; resolved: boolean } {
    const bare = specifier.replace(/\?.*$/, '');
    // A relative import inside the engine stays in the engine.
    if (from.startsWith('engine:') && bare.startsWith('.')) {
        const inEngine = resolveSpecifier(from.slice('engine:'.length), bare, new Set());
        return { to: `engine:${inEngine.to}.ts`.replace(/\.ts\.ts$/, '.ts'), resolved: true };
    }
    let base: string | null = null;
    for (const [alias, folder] of Object.entries(aliases)) {
        if (bare.startsWith(alias)) base = normalise(folder + bare.slice(alias.length));
    }
    // The engine, as a game imports it (`apparatus/<path>`): its file, under `engine:`.
    if (bare.startsWith(ENGINE_PACKAGE)) return { to: `engine:${bare.slice(ENGINE_PACKAGE.length)}.ts`, resolved: true };
    if (base === null) {
        if (!bare.startsWith('.')) return { to: `package:${packageName(bare)}`, resolved: true };
        const dir = from.includes('/') ? from.slice(0, from.lastIndexOf('/')) : '';
        base = normalise(`${dir}/${bare}`);
    }
    if (base.startsWith('../')) return { to: `outside:${base}`, resolved: true };
    for (const candidate of [base, `${base}.ts`, `${base}/index.ts`]) {
        if (files.has(candidate)) return { to: candidate, resolved: true };
    }
    return { to: base, resolved: false };
}

/** A file's imports, resolved. `sources` maps every `.ts` path in the tree to its text. */
export function importsOf(file: string, sources: ReadonlyMap<string, string>, aliases: Aliases = NO_ALIASES): ResolvedImport[] {
    const source = sources.get(file);
    if (source === undefined) throw new Error(`No such file in the tree: ${file}`);
    const files = new Set(sources.keys());
    return extractSpecifiers(source).map((ref) => ({ ...ref, from: file, ...resolveSpecifier(file, ref.specifier, files, aliases) }));
}

/** Every file's imports, resolved, files in path order; given the parser, those the transpiler drops whole are `typeOnly` (see `erasedImports`). */
export function allImports(sources: ReadonlyMap<string, string>, parse?: ParseTypeScript, aliases: Aliases = NO_ALIASES): ResolvedImport[] {
    const files = new Set(sources.keys());
    return [...sources.keys()].sort().flatMap((file) => {
        const source = sources.get(file)!;
        const erased = parse === undefined ? undefined : erasedImports(source, parse, file);
        return extractSpecifiers(source, erased).map((ref) => ({ ...ref, from: file, ...resolveSpecifier(file, ref.specifier, files, aliases) }));
    });
}

/** Whether code may treat this file as a test or test support: `*.test.ts`, or inside a `testing/` folder. */
export function isTestCode(path: string): boolean {
    return matches(['**/*.test.ts', '**/testing/**'], path);
}

const globCache = new Map<string, RegExp>();

function globToRegExp(glob: string): RegExp {
    let re = globCache.get(glob);
    if (!re) {
        let body = '';
        for (let k = 0; k < glob.length; k++) {
            const c = glob[k];
            if (c === '*' && glob[k + 1] === '*') {
                if (glob[k + 2] === '/') {
                    body += '(?:.*/)?';
                    k += 2;
                } else {
                    body += '.*';
                    k += 1;
                }
            } else if (c === '*') {
                body += '[^/]*';
            } else {
                body += c.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
            }
        }
        re = new RegExp(`^${body}$`);
        globCache.set(glob, re);
    }
    return re;
}

const PREFIXES = ['package:', 'outside:', 'engine:'];

/**
 * Whether a path matches any of the globs: `**` is any number of folders, `*`
 * anything within one. A `package:` or `outside:` target matches only globs
 * that start the same way, so `**` means "any file in the tree".
 */
export function matches(globs: string | readonly string[], path: string): boolean {
    const prefix = PREFIXES.find((p) => path.startsWith(p)) ?? '';
    for (const glob of typeof globs === 'string' ? [globs] : globs) {
        const globPrefix = PREFIXES.find((p) => glob.startsWith(p)) ?? '';
        if (globPrefix !== prefix) continue;
        if (globToRegExp(glob).test(path)) return true;
    }
    return false;
}
