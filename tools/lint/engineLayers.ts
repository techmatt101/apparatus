// The engine's own layering (layerRules.ts), held by `apparatus/layers` and its neighbours (architecturePlugin.ts).
//
//   dialect/       the AssemblyScript dialect's ambient names and their JavaScript: imports nothing
//   contract/      what both sides compile (records, enums, plain data): imports only contract
//   sim/           the simulation's core, headless: imports only sim and contract
//   runtime/       the page's side of a game's module (its host, wire reader, chunk worker): runtime and contract
//   client/        drawing, sound, devices: client and contract
//   <module>/      an optional module (mapgen, nav, pickups...): its sim/ and contract/ under the same rules, reaching
//                  core and, sparingly, other modules
//   tools/         the toolchain (asc, Vite, lint): Node, not held here
//
// Core never imports a module: a game that leaves a module out still builds. Test support (`testing/`) is for tests,
// and a test may reach a module's test support from core (the chunk fixtures).
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NO_ALIASES } from './architecture.scan.ts';
import { LayerLint, type LayerTable, type Rule } from './layerRules.ts';

/** The engine's core folders; every other folder at its top (but its tools and packages) is a module. */
export const CORE = ['dialect', 'contract', 'sim', 'runtime', 'client'];
const NOT_SOURCE = ['tools', 'node_modules'];

/** The engine's modules, as its top folders say. */
export const MODULES : readonly string[] = readdirSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..'), { withFileTypes: true })
    .filter((each) => each.isDirectory() && !each.name.startsWith('.') && !CORE.includes(each.name) && !NOT_SOURCE.includes(each.name))
    .map((each) => each.name)
    .sort();

const TEST_CODE = ['**/*.test.ts', '**/testing/**'];
/** The toolchain, and the configuration files at the top. */
const TOOLS = ['tools/**', '*.ts'];
const IN_CORE = CORE.map((folder) => `${folder}/**`);
const IN_A_MODULE = MODULES.map((module) => `${module}/**`);
/** What tests may import besides what their layer may: vitest, and Node's own modules. */
const TEST_PACKAGES = ['package:vitest', 'package:node:*'];

/** A layer's rule, and its twin for its tests (which may also use vitest and Node). */
function layer(name : string, from : readonly string[], mayImport : readonly string[], why : string) : Rule[] {
    return [
        { name, from, except: [...TEST_CODE, ...TOOLS], mayImport, why },
        { name: `${name} (tests)`, from: from.flatMap((glob) => TEST_CODE.map((test) => glob.replace(/\*\*$/, test))), mayImport: [...mayImport, ...TEST_PACKAGES], why },
    ];
}

export const ENGINE_RULES : readonly Rule[] = [
    ...layer('contract imports only contract', ['contract/**', '*/contract/**'], ['contract/**', '*/contract/**'],
        'The contract is what both sides compile: records, enums and plain data, depending on nothing else.'),
    ...layer('sim imports only sim and contract', ['sim/**', '*/sim/**'], ['sim/**', 'contract/**', '*/sim/**', '*/contract/**'],
        'The simulation runs headless, as WebAssembly or as TypeScript under the tests: no page, canvas, sound or clock.'),
    ...layer('runtime imports only runtime and contract', ['runtime/**'], ['runtime/**', 'contract/**', '*/contract/**'],
        'The runtime is the page\'s side of a game\'s module: it reads the module\'s numbers into the contract\'s records, and runs none of the rules.'),
    ...layer('client imports only client and contract', ['client/**', '*/client/**'], ['client/**', 'contract/**', '*/client/**', '*/contract/**'],
        'The client draws and plays what the simulation hands over through the contract.'),
    {
        name: 'the dialect imports nothing',
        from: ['dialect/**'],
        mayImport: [],
        why: 'The dialect is the ambient names every dialect file assumes and their JavaScript, loaded before anything else.',
    },
    {
        name: 'core never imports a module',
        from: IN_CORE,
        except: TEST_CODE,
        mayNotImport: IN_A_MODULE,
        why: 'A game may leave any module out: core works without it. A module hooks into core, never the other way round.',
    },
    {
        name: 'only tests use test support',
        lint: LayerLint.TEST_SUPPORT,
        from: ['**'],
        except: [...TEST_CODE, ...TOOLS],
        mayNotImport: ['**/testing/**'],
        why: 'Test support (fixtures, builders, fakes) is for tests: the engine a game ships never carries it.',
    },
    {
        name: 'no packages in the engine\'s sources',
        lint: LayerLint.PACKAGES,
        from: ['**'],
        except: [...TEST_CODE, ...TOOLS],
        mayNotImport: ['package:**', 'outside:**'],
        why: 'The engine\'s sources depend on nothing but themselves (and the browser, through the client): its packages are for its tools and tests.',
    },
];

export const ENGINE_LAYERS : LayerTable = { rules: ENGINE_RULES, aliases: NO_ALIASES, treeName: 'the engine' };
