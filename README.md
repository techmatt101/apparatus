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
| `client/` | TypeScript, WebGPU only, not the dialect: `render/` (the `Renderer`, the draw list in `render/draw/`, its WebGPU executor in `render/gpu/` with its shaders as `.wgsl.ts` modules, textures, the canvas pool, `TextPictures`, `GlyphSet`, `ArtSprite`, the sprite cache, `PictureGate`, `Painters<F>`), `paint/` (picture requests, the art registry, picture records, the paint service and `runPaintWorker`, the store, the supply, fonts in the worker), `chunks/` (floor streaming: `ChunkBitmaps<L>`, `FloorSource<L>`), `testing/` (the draw log a game's draw-list golden hashes, fake and logging canvases), `audio/` (`AudioMixer`, `MusicLayer`, `musicLoop`; a fake Web Audio for tests), `platform/` (`haptics`, `storedFlag`, `screenEdges`, `screenSize`), `input/` (keyboard and mouse, touch, the key map, filling a game's `InputTarget` by its own table of actions; test support with a `TestAction` table), `shell/` (`Curtain` and `CurtainLayer`, `LoadingScreen` with a game's words, `BetweenFrames`), `debug/` (`DebugOverlay<F>` over a game's `DebugLayers<F>`, `HitchMeter`), and `chunks/floorInView`. The game shell itself (`GameShell`, the game loop) is still to come |
| modules | `particles/client/` (`ParticleSystem`), `mapgen/sim/` (generation kernels, `asciiChunks`, chunk fixtures), `nav/sim/` (`Route`, stuck watchers, sweeps, `SpotFinder`), `pickups/sim/`, `throwables/sim/` (`FlyingProps`), `characters/sim/` (`CharacterAnimator`, the character factory). More to come with the client |
| `tools/` | `asc/` (the wasm build, `buildWasm`; `checkAsc`; `lib/engineMath.ts`, the Math every build uses), `vite/` (the Vite plugin), `lint/` (the import and dialect scanners, the layers check, the engine's layers table and its two oxlint plugins) |

**Core and modules.** Core is `dialect/`, `contract/`, `sim/`, `runtime/` and `client/`: every game has all of it, and
none of it imports a module. A module (`mapgen/`, `nav/`, `pickups/`, `throwables/`, `characters/`, `particles/`, and more to come)
is optional: it has the `sim/`, `contract/` and `client/` halves it needs, imports core and, sparingly, another module,
and a game that leaves it out still builds. Three things the plan had as modules are core today, because core itself
uses them: pathfinding (`sim/world/pathfinding.ts`: the tile map uses it), the doors (`sim/doors/`: the component
directory holds the door's slot) and saving (`sim/save/`: `FeatureCore` writes through `SaveWriter`). They become
modules only when those seams are cut.

**Singletons.** `client/` keeps some state per module (the art registry, picture records, the sprite cache, the
resolution, `PictureGate`, a game's `TextPictures` and glyph sets): a page or a worker must load one copy of the engine.
It does as long as the game imports it by the one spelling, `apparatus/<path>`, through the one link; no Vite
`dedupe` or `preserveSymlinks` setting is needed.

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

## Before publishing

The engine is used today as a path (`file:../apparatus`), and some of it relies on that:

- Its tools (`tools/asc`, `tools/vite`, `tools/lint`) are `.ts` files that Node runs by stripping their types. Node does
  that only for a file outside `node_modules`: it works because the link's real path is outside. A published package
  would need them compiled to JavaScript, or a loader.
- `exports` maps every `apparatus/<path>` to `<path>.ts`: a game compiles the engine's sources itself (asc needs them as
  sources anyway). A published package would keep that, but should say which paths are its API.
