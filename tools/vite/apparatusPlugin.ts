import { readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { Plugin, ResolvedConfig, ViteDevServer } from 'vite';
import { type AscFlags, buildWasm, ENGINE_LIB, ENGINE_ROOT, type Built } from '../asc/wasm.ts';

/** The engine's folders no game's wasm is built from. */
const NOT_BUILT = ['node_modules', 'tools', 'client', 'runtime', 'bench'];

/** What a game's WebAssembly build is, for its page. */
export interface ApparatusOptions {
    /** The game's wasm entry: a file under the Vite root whose exports the page calls. */
    readonly entry : string;
    /** The game's folders (under the Vite root) the module is built from: a change to a file in one builds it again under the dev server. */
    readonly sources : readonly string[];
    /** What the page imports for the bindings' `instantiate` and `wasmUrl` (`virtual:<game>-wasm`). */
    readonly virtualId : string;
    /** The built module's name as an emitted asset (`<game>.wasm`). */
    readonly assetName : string;
    /** What the dev server's messages begin with (the game's name). */
    readonly label? : string;
    /** The environment variable that sets the dev server's optimisation level (0 unless set). */
    readonly optimizeVariable? : string;
    /**
     * The build's own flags (`buildWasm`'s): the engine's Math, asc's minimal runtime and raw bindings unless said. With
     * `bindings: 'none'` the page is given `wasmUrl` alone, and instantiates the module with its own imports.
     */
    readonly asc? : AscFlags;
}

/**
 * A game's rules, built as WebAssembly with asc (tools/asc/wasm.ts, which keeps each build by a hash of its sources,
 * the engine's included) and handed to the page as `virtualId`: the bindings' `instantiate`, and `wasmUrl`.
 *
 * A build (`vite build`) builds it optimised and emits it as a hashed asset. The dev server builds it unoptimised (a
 * second or two), serves it, and builds it again when a file it's built from changes, the game's or the engine's (at
 * its real path, watched as well): the page reloads once it's ready, and a build that fails shows on the page as
 * Vite's error overlay. Not under vitest: tests build the module themselves.
 */
export function apparatus({ entry, sources, virtualId, assetName, label = 'apparatus', optimizeVariable = 'WASM_OPTIMIZE', asc = {} } : ApparatusOptions) : Plugin {
    const resolvedId = `\0${virtualId}`;
    const devPath = `/@${virtualId.replace(/[^\w-]/g, '-')}/`;
    let config : ResolvedConfig;
    let latest : Promise<Built> | null = null;
    const optimize = () => config.command === 'build' ? 3 : Number(process.env[optimizeVariable] ?? 0);
    const build = () => {
        latest = buildWasm({ ...asc, root: config.root, entry, sources, optimize: optimize() });
        return latest;
    };
    const current = () => latest ?? build();
    /** Whether a changed file is one the module is built from: a game source, or an engine source or library file. */
    const isSource = (file : string) : boolean => {
        if (!file.endsWith('.ts') || file.endsWith('.test.ts') || file.split(sep).includes('testing')) return false;
        const inGame = relative(config.root, file).split(sep).join('/');
        if (!inGame.startsWith('../') && !isAbsolute(inGame) && sources.some((folder) => inGame.startsWith(`${folder.replace(/\/$/, '')}/`))) return true;
        const inLib = relative(ENGINE_LIB, file);
        if (!inLib.startsWith('..') && !isAbsolute(inLib)) return true;
        const inEngine = relative(ENGINE_ROOT, file).split(sep);
        return inEngine[0] !== '..' && !isAbsolute(relative(ENGINE_ROOT, file)) && !inEngine[0].startsWith('.') && !NOT_BUILT.includes(inEngine[0]);
    };
    return {
        name: 'apparatus-wasm',
        apply: () => process.env.VITEST === undefined,
        configResolved(resolved) {
            config = resolved;
        },
        resolveId(id) {
            return id === virtualId ? resolvedId : undefined;
        },
        async load(id) {
            if (id !== resolvedId) return undefined;
            const built = await current();
            const bindings = built.bindings === null ? '' : await readFile(built.bindings, 'utf8');
            if (config.command === 'build') {
                const ref = this.emitFile({ type: 'asset', name: assetName, source: await readFile(built.wasm) });
                return `${bindings}\nexport const wasmUrl = import.meta.ROLLUP_FILE_URL_${ref};\n`;
            }
            return `${bindings}\nexport const wasmUrl = ${JSON.stringify(`${devPath}${encodeURIComponent(built.wasm)}`)};\n`;
        },
        configureServer(server : ViteDevServer) {
            server.middlewares.use(devPath, (request, response, next) => {
                void current().then(async (built) => {
                    const asked = decodeURIComponent((request.url ?? '').slice(1).split('?')[0]);
                    if (asked !== built.wasm) return next();
                    response.setHeader('Content-Type', 'application/wasm');
                    response.setHeader('Cache-Control', 'no-cache');
                    response.end(await readFile(built.wasm));
                }, next);
            });
            const log = server.config.logger;
            void current().then((built) => log.info(`${label}: game built as wasm (${(built.bytes / 1024).toFixed(0)} KiB, ${built.seconds.toFixed(1)}s)`),
                (error : unknown) => log.error(`${label}: the game's wasm didn't build\n${String(error)}`));
            // The engine sits outside the game's root (a symlink in its node_modules): watched at its real path too.
            const engineFolders = readdirSync(ENGINE_ROOT, { withFileTypes: true })
                .filter((each) => each.isDirectory() && !each.name.startsWith('.') && !NOT_BUILT.includes(each.name))
                .map((each) => join(ENGINE_ROOT, each.name));
            server.watcher.add([...engineFolders, ENGINE_LIB]);
            let waiting : ReturnType<typeof setTimeout> | null = null;
            server.watcher.on('change', (file) => {
                if (!isSource(resolve(config.root, file))) return;
                // A save that touches several files builds once.
                if (waiting !== null) clearTimeout(waiting);
                waiting = setTimeout(() => {
                    waiting = null;
                    log.info(`${label}: building the game as wasm again…`, { timestamp: true });
                    build().then((built) => {
                        log.info(`${label}: game built as wasm (${built.seconds.toFixed(1)}s): reloading`, { timestamp: true });
                        const module = server.moduleGraph.getModuleById(resolvedId);
                        if (module !== undefined) server.moduleGraph.invalidateModule(module);
                        server.ws.send({ type: 'full-reload' });
                    }, (error : unknown) => {
                        const message = String(error);
                        log.error(`${label}: the game's wasm didn't build\n${message}`, { timestamp: true });
                        server.ws.send({ type: 'error', err: { message: `The game's wasm didn't build:\n${message}`, stack: '', plugin: 'apparatus-wasm', id: resolve(config.root, entry) } });
                    });
                }, 100);
            });
        },
    };
}
