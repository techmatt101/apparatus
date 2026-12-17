import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { buildWasm, loadWasm } from './wasm.ts';

// A game of plain AssemblyScript (asc's own Math, its own imports) built as it was before the engine, beside the
// engine's own build of the same file.
const root = mkdtempSync(join(tmpdir(), 'apparatus-wasm-test-'));
writeFileSync(join(root, 'tiny.ts'), [
    'declare function told(value : f64) : void;',
    'export function sine(x : f64) : f64 { return Math.sin(x); }',
    'export function checked(x : i32) : i32 { assert(x > 0); return x; }',
    'export function tell(x : f64) : void { told(x); }',
    '',
].join('\n'));

afterAll(() => rmSync(root, { recursive: true, force: true }));

interface Tiny {
    sine(x : number) : number;
    checked(x : number) : number;
    tell(x : number) : void;
}

describe('buildWasm', () => {
    it('builds plain AssemblyScript with asc\'s Math, its own runtime, no bindings and no asserts, instantiated with its own imports', async () => {
        const built = await buildWasm({ root, entry: 'tiny.ts', sources: ['.'], optimize: 0, math: 'asc', runtime: 'stub', bindings: 'none', noAssert: true });
        expect(built.bindings).toBe(null);
        const heard : number[] = [];
        const imports = { tiny: { told: (value : number) => heard.push(value) }, env: { abort: () => { throw new Error('aborted'); } } };
        const tiny = await loadWasm(built, imports) as Tiny;
        expect(tiny.sine(0.5)).toBe(Math.sin(0.5));
        // Without asserts a failing one is no trap.
        expect(tiny.checked(-1)).toBe(-1);
        tiny.tell(7);
        expect(heard).toEqual([7]);
        const imported = WebAssembly.Module.imports(await WebAssembly.compile((await import('node:fs')).readFileSync(built.wasm)));
        expect(imported.map((each) => `${each.module}.${each.name}`).sort()).toEqual(['tiny.told']);
    });

    it('builds with the engine\'s Math and raw bindings unless told otherwise, asserts kept', async () => {
        const built = await buildWasm({ root, entry: 'tiny.ts', sources: ['.'], optimize: 0 });
        expect(built.bindings).not.toBe(null);
        const imported = WebAssembly.Module.imports(await WebAssembly.compile((await import('node:fs')).readFileSync(built.wasm)));
        // EngineMath takes what IEEE 754 leaves inexact from the host.
        expect(imported.some((each) => each.name.includes('sin'))).toBe(true);
        const tiny = await loadWasm(built, { tiny: { told: () => {} }, env: { abort: () => { throw new Error('aborted'); } } }) as Tiny;
        expect(() => tiny.checked(-1)).toThrow();
    });
});
