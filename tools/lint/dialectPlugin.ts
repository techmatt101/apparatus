// What is outside the AssemblyScript dialect (`dialect.scan.ts`), as an oxlint JS plugin: one lint rule per rule of the
// scanner (`dialect/<id>` in `.oxlintrc.json`, each with its own severity), reporting each finding at its line with
// what the rule bans and what to write instead. Tests and test support are not held to it.
//
// The scan of one file needs what every dialect file declares (an object literal is judged by the class or interface
// it is written for, wherever that is), so the first file linted reads and learns them all from disk, once a run; the
// file itself is scanned as the linter hands it over.
//
// This module's default export is the engine's own plugin, over the engine's dialect files. A game's plugin is
// `dialectPlugin(root, scope)` over its own folder, exported as the default of a module of its own (oxlint loads a
// plugin by path): it learns the engine's declarations too (as `engine:<path>`, the way the layers resolve a game's
// `apparatus/<path>` imports), so an object literal a game writes for an engine class is judged by that class.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DIALECT_RULES, ENGINE_DIALECT, isDialectFile, learnDialect, scanDialectFile, type DialectFacts, type DialectFinding, type DialectScope } from './dialect.scan.ts';
import { LintRoot, lineRule, oncePerFile, parse, type LintRule } from './lintRule.ts';

/** The engine's own folder. */
const ENGINE_FOLDER = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ENGINE = new LintRoot(ENGINE_FOLDER);

/** The engine's dialect files, with their text, keyed by `prefix` and their path in the engine. */
function engineSources(into : Map<string, string>, prefix : string) : void {
    for (const path of ENGINE.files()) {
        if (isDialectFile(path, ENGINE_DIALECT)) into.set(`${prefix}${path}`, readFileSync(join(ENGINE_FOLDER, path), 'utf8'));
    }
}

/** The plugin's shape, as oxlint loads it. */
export interface DialectPlugin {
    readonly meta : { readonly name : string };
    readonly rules : Record<string, LintRule>;
}

/**
 * The dialect's rules over the files of `folder` that `scope` holds to it. A game's (`root` its folder) also learns
 * the engine's declarations; the engine's (`isEngine`) has only its own.
 */
export function dialectPlugin(folder : string, scope : DialectScope, isEngine = false) : DialectPlugin {
    const root = new LintRoot(folder);
    let facts : DialectFacts | null = null;
    const learnt = () : DialectFacts => {
        if (facts === null) {
            const sources = new Map<string, string>();
            if (isEngine) {
                engineSources(sources, '');
            } else {
                for (const path of root.files()) {
                    if (isDialectFile(path, scope)) sources.set(path, readFileSync(join(folder, path), 'utf8'));
                }
                engineSources(sources, 'engine:');
            }
            facts = learnDialect(sources, parse);
        }
        return facts;
    };
    const findings = oncePerFile((file : string, source : string) : DialectFinding[] => {
        if (!isDialectFile(file, scope)) return [];
        return scanDialectFile(file, source, parse(source, { lang: 'ts', preserveParens: false }, file), learnt());
    });
    const rules : Record<string, LintRule> = {};
    for (const info of DIALECT_RULES) {
        rules[info.rule] = lineRule(root, `Outside the AssemblyScript dialect: ${info.bans}.`, (file, source) =>
            findings(file, source)
                .filter((each) => each.rule === info.rule)
                .map((each) => ({ line: each.line, message: `${info.bans}${each.detail === '' ? '' : ` [${each.detail}]`}. Write instead: ${info.instead}` })));
    }
    return { meta: { name: 'dialect' }, rules };
}

export default dialectPlugin(ENGINE_FOLDER, ENGINE_DIALECT, true);
