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
| `client/` | TypeScript, WebGPU only, not the dialect: `render/` (the `Renderer`, the draw list in `render/draw/`, its WebGPU executor in `render/gpu/` with its shaders as `.wgsl.ts` modules, textures, the canvas pool, `TextPictures`, `GlyphSet`, `ArtSprite`, the sprite cache, `PictureGate`, `Painters<F>`), `paint/` (picture requests, the art registry, picture records, the paint service and `runPaintWorker`, the store, the supply, fonts in the worker, `picturesPaintedHere` for dev pages and tests), `chunks/` (floor streaming: `ChunkBitmaps<L>`, `FloorSource<L>`), `testing/` (the draw log a game's draw-list golden hashes, fake and logging canvases), `audio/` (`AudioMixer`, `MusicLayer`, `musicLoop`; a fake Web Audio for tests), `platform/` (`haptics`, `storedFlag`, `screenEdges`, `screenSize`), `input/` (keyboard and mouse, touch, the key map, filling a game's `InputTarget` by its own table of actions; test support with a `TestAction` table), `shell/` (`GameShell`, the page round a game's host, and its `GameLoop`; `Curtain` and `CurtainLayer`, `LoadingScreen` with a game's words, `BetweenFrames`), `debug/` (`DebugOverlay<F>` over a game's `DebugLayers<F>`, `HitchMeter`), `poses/` (what a pose is: `Pose<F, S>`, `PoseFigure`, `POSE_X`/`POSE_Y`), `devPages/` (`runDrawGallery`, `runPainterGallery`, `runPaintCheck`: a game's dev pages are thin files handing these its own), and `chunks/floorInView` |
| modules | `particles/client/` (`ParticleSystem`), `mapgen/sim/` (generation kernels, `asciiChunks`, chunk fixtures), `nav/sim/` (`Route`, stuck watchers, sweeps, `SpotFinder`), `pickups/sim/`, `throwables/sim/` (`FlyingProps`), `characters/sim/` (`CharacterAnimator`, the character factory). More to come with the client |
| `tools/` | `asc/` (the wasm build, `buildWasm`; `checkAsc`; `lib/engineMath.ts`, the Math every build uses), `vite/` (the Vite plugin), `lint/` (the import and dialect scanners, the layers check, the engine's layers table and its two oxlint plugins), `drawShots/` (`runDrawShots`: a game's pages and scenarios screenshot in headless Chrome and compared with an earlier run; `chrome.mjs`, `png.mjs`, `harness.js`), `paintCheck/` (`runPaintCheckTool`: a game's paint check page run in headless Chrome) |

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
- **Seeing it drawn.** `apparatus/tools/drawShots/drawShots.mjs` is run from a thin script of the game's
  (`await runDrawShots(config)`): its draw gallery and painter gallery pages (the `runDrawGallery` and
  `runPainterGallery` pages), the games it shoots on a fixed frame, how its page shows the game (an expression for when
  it is ready, and one for the game: its `gpu`, `frame` and `hitches`), the page's own pieces to hide, and its
  scenarios. A scenario is `{ name, path, play(driver) }`, `play` driving the page through the driver (`eval`, `step`,
  `key`, `loseDevice`, `shot`); `stepsPlayer(steps, actions)` makes one from a list of steps, with the game's own steps
  as `actions`. It starts no server; every browser it starts is headless and muted. `--against <earlier run>` compares
  each picture with the earlier one's; `--keep-going` reports a part that throws and goes on to the next. It does not
  wait for the camera to reach its target before a shot: Cake Adventure's shots are taken with the camera still
  easing, and waiting would change them. `apparatus/tools/paintCheck/paintCheck.mjs` likewise
  (`await runPaintCheckTool({ command, page })`) runs the game's paint check page (`runPaintCheck`).

## Writing a game on the shell

`client/shell/GameShell.ts` is the page round a game's host. It owns:

- the canvas and the GPU, including a device lost for good (`onGpuGone`) or replaced (the floors repainted, every
  sprite's picture asked for again, all behind the curtain);
- the executor, the picture supply (every picture asked of the paint worker as it is first drawn) and the renderer;
- the chunks' floor pictures and the curtain over the game while they're awaited;
- the loop (`GameLoop`, steps in tenths of a second, at most one a frame), each frame's skeleton and the work between
  frames (the host's own, floor copies, pictures the host says will be wanted);
- the canvas fitted to the screen, the art painted at its resolution, a resize or the page hidden;
- the debug view's canvas, and each frame's parts timed into a `HitchMeter`.

The game keeps everything else: its host, its events, dialogs, HUD, menus, sound, saves, levels, title card and storage.
The shell uses no storage of its own and assumes nothing of a game's view, saves or loading screen.

1. `GameShell.open(canvas, options)` asks for the GPU (null where there's no WebGPU) and fits the canvas, so the game
   can build its host for the screen (`shell.canvas.center`, `shell.zoom`). A game that sets fields of its own first
   calls `GameShell.gpuFor(canvas)` and `new GameShell(canvas, gpu, options)`.
2. `shell.attach(host, input)` takes the host (anything with `ShellHost`'s methods; `SimHostCore` has them all) and an
   `InputHandler` over the game's input record (`ShellInput`: an `InputTarget` with `clearOneOffs`). It makes the
   executor, the pictures, the renderer and the floors, and builds the first frame (`shell.frame`). The game then loads
   its devices on the input, registers its drawings on `shell.renderer`, lays out its UI (`shell.fitUi()`) and shows
   its debug view (`shell.showDebug(layers)`).
3. `shell.loop.start()` plays; `shell.dispose()` takes it all down, so the next level can be built on the same canvas.

The options say what is the game's:

- `view` (`ShellView`): the screen the canvas fills, how sharply to paint, the zoom and the UI's scale for a canvas
  size, and the game's own layout after each fit. A fixed 1200 by 650 canvas returns the same size every time.
- `game` (`ShellGame`): the game's part of each frame, called in this order: `inputRead` (only on a frame that steps),
  the step, `stepped`, the effects played back to `effects`, the floors told of the chunk events, `chunksTaken`, the
  frame built (with the debug view's shapes if `withDebug`), `framed`, `update`, `beforePaint`, the paint, `painted`
  (false: the game was taken down in the frame). `hidden` and `shown` come with the page.
- `sprites` (how the art finds each sprite's picture, and the request for one), `painter`, `widen`, `grey` and
  `budgets`: the picture pipeline's game-specific parts.
- `floors` (optional): the floor's source, how each chunk looks, whether the host streams its chunks, what to do when
  floors can't be painted, and the element the curtain goes under (null: no curtain).
- `hitches` (optional): the meter each frame is timed into. The shell sets its `memory` line; a game adds its own
  lines (`gpuLine`, `workerLine`) and counts (`chunksMade`, from `stepped`).

A game draws with WebGPU passes of its own as drawings on the renderer, at the layers it chooses, before and after the
sprites. The shell's tests (`client/shell/GameShell.test.ts`) run it with no GPU: a fake executor and a fake host.

## Before publishing

The engine is used today as a path (`file:../apparatus`), and some of it relies on that:

- Its tools (`tools/asc`, `tools/vite`, `tools/lint`) are `.ts` files that Node runs by stripping their types. Node does
  that only for a file outside `node_modules`: it works because the link's real path is outside. A published package
  would need them compiled to JavaScript, or a loader.
- `exports` maps every `apparatus/<path>` to `<path>.ts`: a game compiles the engine's sources itself (asc needs them as
  sources anyway). A published package would keep that, but should say which paths are its API.
