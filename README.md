# apparatus

An engine for top-down 2D games in the browser. The simulation is written once, in the subset of TypeScript that
AssemblyScript (asc 0.28) also compiles (the *dialect*): the page runs it as WebAssembly, the tests run the same source
as TypeScript under vitest, and a step-by-step comparison of the two builds is how a game proves they agree. Everything
that presents the game (drawing, painting pictures, sound, devices) is TypeScript in the browser and draws with WebGPU
only.

It was extracted from Cake Adventure (`shauni/src/cake`), which is its first user; ZombieShootdown is its second. The
bar for something to live here is "an engine feature another top-down game would use". Game rules, map generation
rules and art stay in each game.

Fixed for now: tiles of 42 pixels, chunks of 16 by 16 tiles, time steps in tenths of a second.

## Layout

Sources sit at the package root, because asc ignores `package.json`: the folders on disk are the import paths.

| Folder | Holds |
|---|---|
| `dialect/` | The dialect's ambient names (`i32`, `u32`, `f64`...) for TypeScript (`dialect.d.ts`), and `prelude.ts`, their JavaScript |
| `contract/` | Dialect records both sides share: `math/` (easing, the seeded random, in-view and hearing sums), `world/` (the world's measures, tiles, directions, chunk and door records, chunk events, rooms), `frame/` (the frame core, sprite lists and their numbers), `host/` (`SimHostCore`, the wire), `input/`, `effects/` |
| `sim/` | The dialect core: `core/` (entities, components, systems, levels), `world/` (tile maps, chunk streaming and chunks made ahead, solid tiles, rays, paths), `view/` (the camera), `input/`, `doors/`, `geometry/`, `util/` (signals, claims, tunables, pools, timers, stable sorting...), `save/` (the save writer, and `saveJson.ts`, its host side), `game/` (`FeatureCore`, `EffectLog`, `ScreenTaps`), `host/` (`LocalHostCore`, the wasm `WireWriter`), `testing/` (closures for tests) |
| `runtime/` | TypeScript that runs a game's wasm build on the page: `WasmHost` (its step, sprites read in place, garbage collected between frames, its chunk worker), `WireReader`, `ChunkWorker` and its messages, and `makerWorker.ts` (a chunk worker's loop, `runMakerWorker(instantiate)`) |
| `client/` | Not yet moved in (Phase 3): the draw list and its WebGPU executor, the picture pipeline and paint worker, floors, input devices, audio, the platform |
| modules | `mapgen/sim/` (generation kernels, `asciiChunks`, chunk fixtures), `nav/sim/` (`Route`, stuck watchers, sweeps, `SpotFinder`), `pickups/sim/`, `throwables/sim/` (`FlyingProps`), `characters/sim/` (`CharacterAnimator`, the character factory). More to come with the client |
| `tools/` | `asc/` (the wasm build, `buildWasm`; `checkAsc`; `lib/engineMath.ts`, the Math every build uses), `vite/` (the Vite plugin), `lint/` (the import and dialect scanners, the layers check, the engine's layers table and its two oxlint plugins) |

Pathfinding stays in `sim/world/` (the tile map uses it), the doors in `sim/doors/` (the component directory holds the
door's slot) and saving in `sim/save/` (`FeatureCore` writes through it): core may not import a module, so these are
core until the seams that use them are cut.

## Checks

- `npm test`: vitest over every `*.test.ts`, with the prelude as its setup file.
- `npm run check-asc`: asc compiles every dialect file of the engine whole (`contract/`, `sim/` and each module's),
  less tests, test support and `tools/asc/hostOnly.ts`. `node tools/asc/checkAsc.ts <path>` for one path's errors.
- `npm run lint`: oxlint with the engine's plugins: `apparatus/` (the layers table, `tools/lint/engineLayers.ts`) and
  `dialect/` (one rule per construct outside the dialect, for `sim/` and `contract/`, the engine's and each module's).
  `node tools/lint/compileFixtures.mjs` runs the dialect scanner's fixtures through both compilers.
- `npx tsc`: the whole package, tools included.
- A game's own guards (Cake Adventure's goldens, `check:wasm`, drawShots and paintCheck) are the proof a change to
  the engine changed nothing: run them before committing here.

## Rules

- **Core never imports a module.** A module imports core and, sparingly, other modules. The engine's own lint layers
  table holds this.
- **Inside the engine, imports are relative.** A file reached by two spellings is compiled twice by asc (two `Entity`
  classes) and loaded twice by Vite (two copies of every module-level registry).
- **A game imports the engine only as `apparatus/<path>`**, never by a relative path into `node_modules`, a tsconfig
  `paths` entry or a Vite alias.
- **A game's asc build names only the game's own files as entries.** An engine file named on asc's command line gets
  its file path as its identity and is compiled a second time beside the `apparatus/...` copy.
- **`sim/` and `contract/` are the dialect** (see Cake Adventure's README, "The dialect", until this README has its
  own account), and `assemblyscript` is a peer dependency pinned to the version the dialect is checked against.

## Using it from a game

- npm: `"apparatus": "file:../apparatus"`; pnpm: `"apparatus": "link:../apparatus"`. The package's `exports` map
  `apparatus/<path>` to `<path>.ts` (`"./*": "./*.ts"`), so a specifier names a source file without its extension.
  The engine's tools are `.ts` files with erasable syntax only, so Node runs them as they are (they are reached at
  their real path, outside `node_modules`).
- The game's tsconfig takes the dialect's ambient names with `"types": ["apparatus/dialect/dialect"]` (beside its
  own, such as `vite/client`). Every TypeScript program that reaches the engine's dialect files needs
  `verbatimModuleSyntax: false` and `noUnusedParameters: false`.
- The prelude (`apparatus/dialect/prelude`) is the first import of the page's entry, of every worker that runs dialect
  code as TypeScript, and a vitest setup file.
- **The wasm build.** In `vite.config.ts`, the engine's plugin:
  `apparatus({ entry, sources, virtualId, assetName, label?, optimizeVariable? })`
  (`apparatus/tools/vite/apparatusPlugin`) builds the game's entry with asc and gives the page `virtualId`
  (the bindings' `instantiate`, and `wasmUrl`): optimised and emitted as `assetName` for a build, unoptimised under
  the dev server, rebuilt and reloaded when a file of the game's `sources` or of the engine changes. Add it to
  `worker.plugins` too if a worker loads the module. For tests and scripts, `buildWasm({ root, entry, sources })`,
  `compileWasm` and `loadWasm` (`apparatus/tools/asc/wasm`). Builds are kept in the system's temporary folder by a
  hash of every source they could read, the engine's included.
- **check-asc for a game**: `checkAsc({ root, base, folders, hostOnly, label, args })`
  (`apparatus/tools/asc/checkAsc`), which names only the game's files as entries.
- **Lint for a game**: a module whose default export is `dialectPlugin(folder, scope)`
  (`apparatus/tools/lint/dialectPlugin`), listed in the game's `jsPlugins`; its layers as a `LayerTable` checked by
  `breachesIn` (`apparatus/tools/lint/layerRules`), which resolves `apparatus/<path>` as `engine:<path>.ts` so its
  table can say which of the engine each folder may use.
- The game owns its worker entry files and dev pages, each a thin file calling engine functions: its chunk worker is
  `runMakerWorker(instantiate)` with its own `virtual:<game>-wasm`.
