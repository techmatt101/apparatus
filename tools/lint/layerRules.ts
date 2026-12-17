// A tree's layering, held by its import statements, file by file: a table of rules (a game's, in its own tools, or
// the engine's, engineLayers.ts), each saying which files it is about (`from`, less `except`) and either the only
// things they may import (`mayImport`) or things they may never import (`mayNotImport`), or both. Globs: `**` is any
// number of folders, `*` anything within one; `**` alone means any file in the tree, never a package, the engine as a
// game imports it, or anything outside (those are `package:<name>`, `engine:<path>` and `outside:<path>`). A rule
// whose files don't exist yet is simply inert until they do. A linter plugin reports each breach at its import, under
// the lint rule its row names (`lint`, `layers` if it names none).
import { erasedImports, extractSpecifiers, matches, resolveSpecifier, type Aliases, type ParseTypeScript } from './architecture.scan.ts';

/** The lint rules a table's rows are reported under (`<plugin>/<id>`). */
export const LayerLint = {
    /** Which folder may import which. */
    LAYERS: 'layers',
    /** Only tests and test support import a `testing/` folder. */
    TEST_SUPPORT: 'test-support-only-in-tests',
    /** Packages only where a row allows them. */
    PACKAGES: 'packages',
    /** Files only in the folder of their layer or domain. */
    NO_LOOSE_FILES: 'no-loose-files',
} as const;
export type LayerLint = (typeof LayerLint)[keyof typeof LayerLint];

export interface Rule {
    readonly name: string;
    /** The lint rule it is reported under; `layers` if left out. */
    readonly lint?: LayerLint;
    readonly from: readonly string[];
    readonly except?: readonly string[];
    readonly mayImport?: readonly string[];
    readonly mayNotImport?: readonly string[];
    /** For a rule about where files may be, not what they import: no file it's about may exist. */
    readonly noFiles?: boolean;
    readonly why: string;
    /** False keeps a rule written down but not yet held. */
    readonly enabled?: boolean;
    /** Counts only imports that run as the file loads, letting `import type` through. */
    readonly ignoresTypes?: boolean;
    /**
     * A rule about the engine (`apparatus/<path>`, resolved as `engine:<path>.ts`): it sees only the imports of the
     * engine, and every other rule sees none of them.
     */
    readonly aboutEngine?: boolean;
}

export interface Breach {
    readonly lint : string;
    /** 1-based. */
    readonly line : number;
    readonly message : string;
}

/** The lint rule an import that resolves to no file is reported under. */
export const UNRESOLVED_LINT = 'imports-resolve';

const isAbout = (rule : Rule, file : string) : boolean => matches(rule.from, file) && !matches(rule.except ?? [], file);

/** A tree's layering: its rules, the aliases its imports may use, and what the tree is called in a message. */
export interface LayerTable {
    readonly rules : readonly Rule[];
    readonly aliases : Aliases;
    /** `src/cake`, `the engine`. */
    readonly treeName : string;
}

/**
 * What in one file breaks a table's rules: each import a rule forbids it (once per rule and target, at its first
 * line), the file itself if a rule says no file may be where it is, and each import of a TypeScript file that
 * resolves to none. `file` is its path in the tree, `files` every `.ts` path there; given the parser, an import
 * the transpiler drops whole counts as `import type` (see `erasedImports`), as the rules that ignore types need.
 */
export function breachesIn(file : string, source : string, files : ReadonlySet<string>, parse : ParseTypeScript, table : LayerTable) : Breach[] {
    const found : Breach[] = [];
    const seen = new Set<string>();
    const refs = extractSpecifiers(source, erasedImports(source, parse, file))
        .map((ref) => ({ ...ref, ...resolveSpecifier(file, ref.specifier, files, table.aliases) }));
    for (const rule of table.rules) {
        if (rule.enabled === false || !isAbout(rule, file)) continue;
        const lint = rule.lint ?? LayerLint.LAYERS;
        if (rule.noFiles) {
            found.push({ lint, line: 1, message: `Rule "${rule.name}": ${file} should not be here. ${rule.why}` });
            continue;
        }
        for (const { to, typeOnly, specifier, line } of refs) {
            if (rule.ignoresTypes === true && typeOnly) continue;
            if ((rule.aboutEngine === true) !== to.startsWith('engine:')) continue;
            const allowed = rule.mayImport ? matches(rule.mayImport, to) : true;
            const forbidden = rule.mayNotImport ? matches(rule.mayNotImport, to) : false;
            if (allowed && !forbidden) continue;
            const key = `${rule.name}|${to}`;
            if (seen.has(key)) continue;
            seen.add(key);
            found.push({ lint, line, message: `Rule "${rule.name}": ${file} may not import ${to} ('${specifier}'). ${rule.why}` });
        }
    }
    for (const { to, resolved, specifier, line } of refs) {
        if (resolved || /\.(?!ts$)\w+$/.test(to)) continue;
        found.push({ lint: UNRESOLVED_LINT, line, message: `'${specifier}' resolves to no file in ${table.treeName} (looked for ${to}, ${to}.ts and ${to}/index.ts).` });
    }
    return found.sort((a, b) => a.line - b.line);
}
