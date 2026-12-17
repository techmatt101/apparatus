// Builds a game's rules as WebAssembly with asc (0.28), and loads what it built: for the page (the engine's Vite plugin,
// tools/vite/apparatusPlugin.ts, builds it for a game's build and dev server) and for tests that run the rules as wasm
// beside the TypeScript.
//
// The entry is a game file (a path under the game's root) whose exports take and give numbers and typed arrays. It is
// built with `--use Math=EngineMath` (lib/engineMath.ts: WebAssembly's own instructions for what IEEE 754 makes exact,
// the browser's Math for the rest, so the maths is the TypeScript's to the bit) and `--bindings raw` (a module beside
// the wasm whose `instantiate(module)` gives the exports, turning strings, typed arrays and plain records to and from
// JavaScript's: one compiled module, any number of instances), optimised, into a folder of its own under the system's
// temporary folder. The compiler runs in a worker thread (ascWorker.mjs), as for check-asc. Only the entry is named to
// asc: the engine is reached through the game's `apparatus/...` imports, so it is compiled once, as `~lib/apparatus/...`.
//
// A build is kept, by a hash of every source file it could read (the game's `sources`, and the engine's own files at
// their real path), the compiler's version and its options, so a second build of the same sources (another test file,
// the next run) is only that hash. The runtime is asc's minimal one: no shadow stack of references for a collector that
// could run at any allocation, which halves the time the rules take; the garbage is collected only when the host asks
// (`__collect`, between calls, which WasmHost does between frames, or in a step when no one gives it that time).
// `debug: true` keeps the function names and a source map, for a trap's place in the source. `optimize: 0` builds in a
// second or two where the default (3, as shipped) takes half a minute, and runs a little slower.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';

/** The engine's own folder, at its real path (a game reaches it through a symlink in its node_modules). */
export const ENGINE_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
/** asc's library files for every build: the Math it uses (lib/engineMath.ts). */
export const ENGINE_LIB = join(ENGINE_ROOT, 'tools', 'asc', 'lib');
/** The engine's folders a build may read, besides the game's: everything but its tools, packages and baselines. */
const ENGINE_SKIPPED = new Set(['node_modules', 'tools', '.baselines', '.git', 'bench']);
const CACHE = join(tmpdir(), 'apparatus-wasm-cache');

/** A built module: where the wasm and its bindings are, its size in bytes and how long the build took (0 when kept). */
export interface Built {
    readonly wasm : string;
    readonly bindings : string;
    readonly bytes : number;
    readonly seconds : number;
}

/** What to build: the game's root folder, its entry (a path under the root), and the folders (under the root) it is built from. */
export interface BuildOptions {
    readonly root : string;
    readonly entry : string;
    readonly sources : readonly string[];
    /** asc's library folder (the engine's own, with EngineMath, unless a game has its own). */
    readonly lib? : string;
    readonly debug? : boolean;
    readonly optimize? : number;
}

/** Runs asc in a worker thread, with `argv` as its command line. */
export function runAsc(argv : readonly string[]) : Promise<{ ok : boolean; errors : string }> {
    const worker = new Worker(new URL('./ascWorker.mjs', import.meta.url));
    return new Promise((resolve) => {
        worker.once('message', (result : { ok : boolean; errors : string }) => {
            void worker.terminate();
            resolve(result);
        });
        worker.postMessage({ id: 0, argv });
    });
}

function hashSources(hash : ReturnType<typeof createHash>, dir : string, root : string, top = false) : void {
    if (!existsSync(dir)) return;
    for (const name of readdirSync(dir).sort()) {
        if (top && ENGINE_SKIPPED.has(name)) continue;
        const path = join(dir, name);
        if (statSync(path).isDirectory()) {
            if (name !== 'node_modules') hashSources(hash, path, root);
        } else if (name.endsWith('.ts') && !name.endsWith('.test.ts')) {
            hash.update(relative(root, path)).update(readFileSync(path));
        }
    }
}

function versionOfAsc() : string {
    const require = createRequire(import.meta.url);
    return (JSON.parse(readFileSync(require.resolve('assemblyscript/package.json'), 'utf8')) as { version : string }).version;
}

/** Builds the game's `entry`, or finds the same build kept. Throws with asc's errors if it doesn't compile. */
export async function buildWasm({ root, entry, sources, lib = ENGINE_LIB, debug = false, optimize = 3 } : BuildOptions) : Promise<Built> {
    const name = basename(entry, '.ts');
    const options = ['--runtime', 'minimal', '--lib', relative(root, lib), '--use', 'Math=EngineMath', '--optimizeLevel', String(optimize), '--shrinkLevel', '0',
        '--bindings', 'raw', ...(debug ? ['--debug', '--sourceMap'] : [])];
    const started = Date.now();
    const hash = createHash('sha256').update(versionOfAsc()).update(entry).update(options.join(' '));
    for (const dir of sources) hashSources(hash, join(root, dir), root);
    hashSources(hash, ENGINE_ROOT, ENGINE_ROOT, true);
    hashSources(hash, lib, lib);
    const kept = join(CACHE, `${name}-${hash.digest('hex').slice(0, 24)}`);
    const found = (dir : string) : Built => ({ wasm: join(dir, `${name}.wasm`), bindings: join(dir, `${name}.js`), bytes: statSync(join(dir, `${name}.wasm`)).size, seconds: (Date.now() - started) / 1000 });
    if (existsSync(join(kept, `${name}.js`))) return found(kept);
    mkdirSync(CACHE, { recursive: true });
    const dir = mkdtempSync(join(CACHE, `${name}-building-`));
    const wasm = join(dir, `${name}.wasm`);
    const { ok, errors } = await runAsc([entry, '--baseDir', root, '--noColors', ...options, '--outFile', relative(root, wasm)]);
    if (!ok) throw new Error(`asc could not build ${entry}:\n${errors}`);
    // Kept whole or not at all: a build finished at the same moment elsewhere is as good.
    try {
        renameSync(dir, kept);
    } catch {
        rmSync(dir, { recursive: true, force: true });
    }
    return found(kept);
}

/** A built module compiled, with its bindings' `instantiate`. */
export interface Compiled {
    readonly module : WebAssembly.Module;
    readonly instantiate : (module : WebAssembly.Module, imports : object) => Promise<unknown>;
}

const compiled = new Map<string, Promise<Compiled>>();

/** A built module compiled (once for each build), with its bindings' `instantiate`. */
export function compileWasm(built : Built) : Promise<Compiled> {
    let found = compiled.get(built.wasm);
    if (found === undefined) {
        found = Promise.all([WebAssembly.compile(readFileSync(built.wasm)), import(/* @vite-ignore */ pathToFileURL(built.bindings).href)])
            .then(([module, bindings]) => ({ module, instantiate: (bindings as Compiled).instantiate }));
        compiled.set(built.wasm, found);
    }
    return found;
}

/** A fresh instance of a built module (its own memory, so every cache in it starts empty): its exports. */
export async function loadWasm(built : Built) : Promise<unknown> {
    const { module, instantiate } = await compileWasm(built);
    return instantiate(module, {});
}
