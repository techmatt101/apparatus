// The engine's own import rules for each of its files, as an oxlint JS plugin (`apparatus/<rule>` in `.oxlintrc.json`):
// its layers (engineLayers.ts, held through layerRules.ts) and every import resolving to a file. A game holds its own
// layering with its own table and plugin, over the same layerRules.ts.
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ENGINE_LAYERS } from './engineLayers.ts';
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
};

export default { meta: { name: 'apparatus' }, rules };
