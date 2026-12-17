// The engine's own rules for each of its files, as an oxlint JS plugin (`apparatus/<rule>` in `.oxlintrc.json`): its
// layers (engineLayers.ts, held through layerRules.ts), every import resolving to a file, and no 2D canvas or magic
// string but where engineTables.ts allows. A game holds its own files with its own tables and plugin, over the same
// layerRules.ts and scanners.
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ENGINE_LAYERS } from './engineLayers.ts';
import { canvas2dProblemsIn, unexcusedMagicIn } from './engineTables.ts';
import { breachesIn, LayerLint, UNRESOLVED_LINT, type Breach } from './layerRules.ts';
import { LintRoot, lineRule, oncePerFile, parse, type LintRule } from './lintRule.ts';

const ENGINE = new LintRoot(join(dirname(fileURLToPath(import.meta.url)), '..', '..'));

const breaches = oncePerFile((file : string, source : string) : Breach[] =>
    file.startsWith('tools/') ? [] : breachesIn(file, source, ENGINE.files(file), parse, ENGINE_LAYERS));
const breachesOf = (lint : string) => (file : string, source : string) : Breach[] => breaches(file, source).filter((each) => each.lint === lint);

const rules : Record<string, LintRule> = {
    [LayerLint.LAYERS]: lineRule(ENGINE, 'Each folder imports only what its layer may (tools/lint/engineLayers.ts).', breachesOf(LayerLint.LAYERS)),
    [LayerLint.TEST_SUPPORT]: lineRule(ENGINE, 'Only tests and test support import a testing/ folder.', breachesOf(LayerLint.TEST_SUPPORT)),
    [LayerLint.PACKAGES]: lineRule(ENGINE, 'No packages in the engine\'s sources: vitest and Node in tests only.', breachesOf(LayerLint.PACKAGES)),
    [UNRESOLVED_LINT]: lineRule(ENGINE, 'Every import of a TypeScript file resolves to one.', breachesOf(UNRESOLVED_LINT)),
    'no-magic-strings': lineRule(ENGINE, 'A name the code compares, switches on, looks up by or passes is an enum member.', (file, source) =>
        unexcusedMagicIn(file, source).map((each) => ({
            line: each.line,
            message: `Magic string: ${each.kind} '${each.value}'${each.against === '' ? '' : ` (${each.against})`}. A name the engine compares, ` +
                'switches on, looks up by or passes is an enum member, declared once beside what owns it. Only if it truly isn\'t a name ' +
                '(text, a value a platform API defines), add an exception to MAGIC_EXCEPTIONS in tools/lint/engineTables.ts saying why.',
        }))),
    'no-canvas-2d': lineRule(ENGINE, 'A 2D canvas only where pictures are painted, the debug view and the dev pages (tools/lint/engineTables.ts).', canvas2dProblemsIn),
};

export default { meta: { name: 'apparatus' }, rules };
