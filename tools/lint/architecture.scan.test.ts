import { describe, expect, it } from 'vitest';
import { extractSpecifiers, isTestCode, matches, reExportsIn, resolveSpecifier } from './architecture.scan.ts';

/** A game's aliases, as Cake Adventure's tsconfig has them. */
const ALIASES = { '@contract/': 'contract/', '@sim/': 'sim/', '@client/': 'client/', '@ui/': 'ui/', '@minigames/': 'minigames/', '@app/': 'app/' };

describe('the import scanner', () => {
    it('finds re-exports, and an export of an imported name, but not an export of a local', () => {
        const source = [
            "import { a, type B, c as d } from './one';",
            "import e, * as f from './two';",
            "export { g, h as i } from './three';",
            "export type { J } from './four';",
            "export * from './five';",
            "export * as k from './six';",
            'export const l = 1;',
            'const m = 2;',
            'export { m };',
            'export { a, type B, d as n, m as o };',
            'export type { B as P };',
            'export default e;',
            "export {\n    q,\n    type R,\n} from './seven';",
            "// export { s } from './commented';",
            "const t = \"export * from './in-a-string'\";",
        ].join('\n');
        expect(reExportsIn(source).map((r) => [r.line, r.form, r.specifier, r.names])).toEqual([
            [3, 'from', './three', ['g', 'i']],
            [4, 'from', './four', ['J']],
            [5, 'star', './five', ['*']],
            [6, 'star', './six', ['k']],
            [10, 'imported', './one', ['a', 'B', 'n']],
            [11, 'imported', './one', ['P']],
            [12, 'imported', './two', ['default']],
            [16, 'from', './seven', ['q', 'R']],
        ]);
    });

    it('finds no re-export in a file that only exports its own', () => {
        expect(reExportsIn("import { a } from './a';\nexport const b = a + 1;\nexport function c() { return a; }\nexport class D {}\nexport default class E {}\nexport {};")).toEqual([]);
    });

    it('reads multi-line import lists', () => {
        const refs = extractSpecifiers(`import {\n    a,\n    b as c,\n} from './one';\nimport d, { e } from "../two";\n`);
        expect(refs.map((r) => [r.specifier, r.kind, r.line])).toEqual([
            ['./one', 'import', 4],
            ['../two', 'import', 5],
        ]);
    });

    it('reads re-exports', () => {
        const refs = extractSpecifiers(`export * from './a';\nexport * as b from './b';\nexport { c, type D } from './c';\nexport type { E } from './e';`);
        expect(refs.map((r) => [r.specifier, r.kind, r.typeOnly])).toEqual([
            ['./a', 'export', false],
            ['./b', 'export', false],
            ['./c', 'export', false],
            ['./e', 'export', true],
        ]);
    });

    it('counts type-only imports, and knows them', () => {
        const refs = extractSpecifiers(`import type { A } from './a';\nimport { type B, type C as D } from './b';\nimport { type E, F } from './e';`);
        expect(refs.map((r) => [r.specifier, r.typeOnly])).toEqual([
            ['./a', true],
            ['./b', true],
            ['./e', false],
        ]);
    });

    it('reads side-effect, dynamic and mocked imports', () => {
        const refs = extractSpecifiers(
            `import './styles.css';\nconst m = await import('./lazy');\ntype T = typeof import('lit-html');\n` +
                `vi.mock('lit-html', async (original) => ({ ...await original<typeof import('lit-html')>() }));\n` +
                `const real = await vi.importActual<typeof import('./real')>('./real');\nthing.import('./not-an-import');`,
        );
        expect(refs.map((r) => [r.specifier, r.kind, r.typeOnly])).toEqual([
            ['./styles.css', 'side-effect', false],
            ['./lazy', 'dynamic', false],
            ['lit-html', 'dynamic', true],
            ['lit-html', 'mock', false],
            ['lit-html', 'dynamic', true],
            ['./real', 'dynamic', true],
            ['./real', 'mock', false],
        ]);
    });

    it('ignores imports written in comments, strings, templates and regexes', () => {
        const refs = extractSpecifiers(
            [
                `// import { a } from './commented';`,
                `/* import b from './block';`,
                `   export * from './block-too'; */`,
                `const s = "import c from './in-a-string'";`,
                `const t = \`import d from './in-a-template' \${ x } export * from './after' \`;`,
                `const u = \`\${ \`nested \${ 'y' } import('./deep')\` }\`;`,
                `const r = /from '.\\/in-a-regex'/g;`,
                `const half = a / b; import real from './real';`,
            ].join('\n'),
        );
        expect(refs.map((r) => [r.specifier, r.line])).toEqual([['./real', 8]]);
    });

    it('finds code inside template expressions', () => {
        expect(extractSpecifiers('const t = `${ await import(\'./inside\') }`;').map((r) => r.specifier)).toEqual(['./inside']);
    });

    it('resolves relative paths, folders, aliases, packages and the world outside', () => {
        const files = new Set(['sim/engine/util/Signal.ts', 'sim/game/world/GameWorld.ts', 'sim/game/features/index.ts', 'client/art/door.ts', 'contract/sound.ts', 'ui/Hud.ts', 'minigames/board.ts', 'app/main.ts']);
        const from = 'sim/game/world/GameWorld.ts';
        expect(resolveSpecifier(from, '../../engine/util/Signal', files)).toEqual({ to: 'sim/engine/util/Signal.ts', resolved: true });
        expect(resolveSpecifier(from, '../features', files).to).toBe('sim/game/features/index.ts');
        expect(resolveSpecifier(from, '@sim/engine/util/Signal', files, ALIASES).to).toBe('sim/engine/util/Signal.ts');
        expect(resolveSpecifier(from, '@client/art/door', files, ALIASES).to).toBe('client/art/door.ts');
        expect(resolveSpecifier(from, '@sim/game/features', files, ALIASES).to).toBe('sim/game/features/index.ts');
        expect(resolveSpecifier(from, '@contract/sound', files, ALIASES).to).toBe('contract/sound.ts');
        expect(resolveSpecifier(from, '@ui/Hud', files, ALIASES).to).toBe('ui/Hud.ts');
        expect(resolveSpecifier(from, '@minigames/board', files, ALIASES).to).toBe('minigames/board.ts');
        expect(resolveSpecifier(from, '@app/main', files, ALIASES).to).toBe('app/main.ts');
        expect(resolveSpecifier(from, '../../../../shared/pwa', files).to).toBe('outside:../shared/pwa');
        expect(resolveSpecifier(from, 'lit-html/directives/map.js', files).to).toBe('package:lit-html');
        expect(resolveSpecifier(from, '@scope/pkg/deep', files, ALIASES).to).toBe('package:@scope/pkg');
        expect(resolveSpecifier(from, 'node:fs', files).to).toBe('package:node:fs');
        expect(resolveSpecifier(from, './missing', files)).toEqual({ to: 'sim/game/world/missing', resolved: false });
    });

    it('matches globs folder by folder, and keeps packages and outside paths apart', () => {
        expect(matches('sim/engine/**', 'sim/engine/util/Signal.ts')).toBe(true);
        expect(matches('sim/game/*.ts', 'sim/game/CakeGame.ts')).toBe(true);
        expect(matches('sim/game/*.ts', 'sim/game/world/GameWorld.ts')).toBe(false);
        expect(matches('**/testing/**', 'sim/game/testing/testWorld.ts')).toBe(true);
        expect(matches('**/testing/**', 'testing/x.ts')).toBe(true);
        expect(matches('**/*.test.ts', 'main.test.ts')).toBe(true);
        expect(matches('**', 'package:lit-html')).toBe(false);
        expect(matches('package:**', 'package:lit-html')).toBe(true);
        expect(matches('package:node:*', 'package:node:fs')).toBe(true);
        expect(matches('outside:**', 'outside:../shared/pwa')).toBe(true);
        expect(isTestCode('client/testing/fakeCanvas.ts')).toBe(true);
        expect(isTestCode('ui/Hud.ts')).toBe(false);
    });
});
