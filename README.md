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
| `contract/` | Dialect records both sides share: `math/` (easing, the seeded random, in-view and hearing sums, `remainderOf`), `world/` (the world's measures, tiles, directions, chunk and door records, chunk events, rooms), `frame/` (the frame core, sprite lists and their numbers), `host/` (`SimHostCore`, the wire), `input/`, `effects/` |
| `sim/` | The dialect core: `core/` (entities, components, systems, levels), `world/` (tile maps, chunk streaming and chunks made ahead, solid tiles, rays, paths), `view/` (the camera), `input/`, `doors/`, `geometry/`, `util/` (signals, claims, tunables, pools, timers, stable sorting...), `save/` (the save writer, and `saveJson.ts`, its host side), `game/` (`FeatureCore`, `EffectLog`, `ScreenTaps`), `host/` (`LocalHostCore`, the wasm `WireWriter`), `testing/` (closures for tests) |
| `runtime/` | TypeScript that runs a game's wasm build on the page: `WasmHost` (its step, sprites read in place, garbage collected between frames, its chunk worker), `InPlace` (a module's typed arrays, f64, f32, i32, u32 and u8, read where they lie, for a game with a host of its own), `WireReader`, `ChunkWorker` and its messages, and `makerWorker.ts` (a chunk worker's loop, `runMakerWorker(instantiate)`) |
| `client/` | TypeScript, WebGPU only, not the dialect: `render/` (the `Renderer`, the draw list in `render/draw/`, its WebGPU executor in `render/gpu/` with its shaders as `.wgsl.ts` modules, textures, the canvas pool, `TextPictures`, `GlyphSet`, `ArtSprite`, the sprite cache, `PictureGate`, `Painters<F>`), `paint/` (picture requests, the art registry, picture records, the paint service and `runPaintWorker`, the store, the supply, fonts in the worker, `picturesPaintedHere` for dev pages and tests), `chunks/` (floor streaming: `ChunkBitmaps<L>`, `FloorSource<L>`), `testing/` (the draw log a game's draw-list golden hashes, fake and logging canvases), `audio/` (`AudioMixer`, `MusicLayer`, `musicLoop`; a fake Web Audio for tests), `platform/` (`haptics`, `storedFlag`, `screenEdges`, `screenSize`), `input/` (keyboard and mouse, touch, the gamepad, the key map, filling a game's `InputTarget` by its own table of actions; test support with a `TestAction` table), `shell/` (`GameShell`, the page round a game's host, and its `GameLoop`; `Curtain` and `CurtainLayer`, `LoadingScreen` with a game's words, `BetweenFrames`), `debug/` (`DebugOverlay<F>` over a game's `DebugLayers<F>`, `HitchMeter`), `poses/` (what a pose is: `Pose<F, S>`, `PoseFigure`, `POSE_X`/`POSE_Y`), `devPages/` (`runDrawGallery`, `runPainterGallery`, `runPaintCheck`: a game's dev pages are thin files handing these its own), and `chunks/floorInView` |
| modules | `bench/` (the engine's stress scene: `sim/BodyBench`, boxes added at one spot and pushed apart by the collision system; `contract/BodyFrame`, where they are; `client/BodyDrawing`, one picture each, and `client/BodyRamp`, adding bodies while the frames keep above a rate; a game's bench entry wires them and its own picture), `particles/client/` (`ParticleSystem`), `lighting/` (`sim/`: the `Light`, `Flicker` and `ShadowCaster` components, `LightField` and its visibility polygons, `LightingSystem`, `LightFrameBuilder`; `contract/`: the light layout and `LightFrameRecord`; `client/`: the `Lighting` a game calls, either tier: `LightMap`, tier 1, a light map drawn with the draw list's own commands, and `HdrLighting`, tier 2, the lights drawn in high dynamic range through the renderer hooks, both reading a game's `LightFrame`; and `RecordLightFrame`), `masks/sim/` (`ChunkMasks`: a low resolution mask per chunk, kept while it's unloaded), `mapgen/sim/` (generation kernels, `sharedEdges` for openings both neighbours agree on, `asciiChunks`, chunk fixtures), `nav/sim/` (`Route`, stuck watchers, sweeps, `SpotFinder`), `pickups/sim/`, `throwables/sim/` (`FlyingProps`), `characters/sim/` (`CharacterAnimator`, the character factory), `combat/sim/` (`Health`, `Damage`, `DamageCollisionBehaviour`), `animation/sim/` (`SpriteAnimation`, the sheet-frame `SpriteAnimator`). More to come with the client |
| `tools/` | `asc/` (the wasm build, `buildWasm`; `checkAsc`; `lib/engineMath.ts`, the Math a build uses unless it says `math: 'asc'`), `vite/` (the Vite plugin), `lint/` (the import and dialect scanners, the layers check, the engine's layers table and its two oxlint plugins), `drawShots/` (`runDrawShots`: a game's pages and scenarios screenshot in headless Chrome and compared with an earlier run; `chrome.mjs`, `png.mjs`, `harness.js`), `paintCheck/` (`runPaintCheckTool`: a game's paint check page run in headless Chrome) |

**Core and modules.** Core is `dialect/`, `contract/`, `sim/`, `runtime/` and `client/`: every game has all of it, and
none of it imports a module. A module (`mapgen/`, `nav/`, `pickups/`, `throwables/`, `characters/`, `particles/`, `lighting/`, `masks/`, `combat/`, `animation/`, `bench/`)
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
- `npm run lint`: oxlint with the engine's plugins: `apparatus/` (the layers table, `tools/lint/engineLayers.ts`; no 2D
  canvas and no magic strings but where `tools/lint/engineTables.ts` allows, each place and exception with its reason)
  and `dialect/` (one rule per construct outside the dialect, for `sim/` and `contract/`, the engine's and each
  module's). `tools/lint/engineTables.test.ts` fails on a place or exception that no longer holds anything, so those
  lists only shrink.
  `node tools/lint/compileFixtures.mjs` runs the dialect scanner's fixtures through both compilers.
- `npx tsc`: the whole package, tools included.
- A game's own guards are the proof a change to the engine changed nothing: run them before committing here (see
  "Guards").

## Rules

- **Core never imports a module.** A module imports core and, sparingly, other modules. The engine's own lint layers
  table holds this.
- **Inside the engine, imports are relative.** A file reached by two spellings is compiled twice by asc (two `Entity`
  classes) and loaded twice by Vite (two copies of every module-level registry).
- **A game imports the engine only as `apparatus/<path>`**, never by a relative path into `node_modules`, a tsconfig
  `paths` entry or a Vite alias.
- **A game's asc build names only the game's own files as entries.** An engine file named on asc's command line gets
  its file path as its identity and is compiled a second time beside the `apparatus/...` copy.
- **`sim/` and `contract/` are the dialect** (below), and `assemblyscript` is a peer dependency pinned to the version
  the dialect is checked against.
- **Nothing in the engine names a game.** A name the engine compares or looks up by is an enum member; a game extends
  a record through an interface or a field of its own, never by a field added here (see "Known leaks" for the few
  that are).
- **A seam changes no order.** A base class or hook the engine offers creates no entity, draws no random number and
  changes no construction, update, draw or picture-request order: a game's goldens hold the order.

## The dialect

`sim/` and `contract/` (the engine's and each module's) are written in the subset of TypeScript that AssemblyScript
0.28 compiles too, so one source is both the WebAssembly the page runs and the TypeScript the tests run.
`npm run check-asc` compiles every such file with asc; the `dialect/` lint rules name what is outside it, each an
error; `tools/asc/hostOnly.ts` lists the few files that are TypeScript by nature (`sim/save/saveJson.ts`). The names
both compilers need (`i32`, `u32`, `f64`, `f32` as a type) are in `dialect/`, loaded first by the prelude.

| Not in the dialect | Write |
|---|---|
| `#field`, `import type`, an exported `type` alias | `private field`; a plain import; a class or enum |
| A path alias or a package name for another engine file | A relative path (two spellings are two modules under asc) |
| A field, parameter or return with no type; a whole-number constant with no type | Its type written out (`: number`, or `: i32` for a count or an index) |
| A closure over `this` or a local | A small named class playing the role (`Listener`, `Taker`, `Scale`...); closures are for tests, through `sim/testing/` |
| `for...of`, `.find`, `array.sort` | An indexed loop; `findIndex`; `sortStably` (`sim/util/sortStably.ts`: asc's own sort is not stable) |
| `?.`, `??`, `x?: T`, `undefined`, a union, a tuple, `Record`, an inline object type | `null` and a local tested `!== null`; a sentinel (`NO_GATE`); a class; an array by a numeric enum |
| An object literal typed by an interface; a string enum | A class with initialised fields; a numeric enum with a names table where the value leaves the program |
| Destructuring, spread, rest, `try`, `typeof`, `JSON`, `Date`, `console`, `Math.random` | Fields and fixed arities; none of the rest in the simulation (random is `Random`, `contract/math/random.ts`, seeded) |
| An index from arithmetic | `i32(Math.floor(x))`, never a cast |

What compiles on both and behaves differently: a division of two `i32`s is whole; a number turned into text prints
`3.0` under asc unless it is a whole `i32`; a `Map` read for a missing key, or an array read past its end, stops the
program (check first); a field declared again in a subclass takes the base's value under asc (override a getter);
`instanceof` a generic class tests its default type argument; asc never narrows a field (read it into a local);
`%` on a fraction does not compile with the engine's maths (`tools/asc/lib/engineMath.ts`, which keeps every build's
`Math` the browser's, so both builds agree to the bit). Cake Adventure's README, "The game as WebAssembly", has the
long account of each trap and how its two builds are proved to agree.

## Wiring a game

A game is its rules in the dialect, its presentation in TypeScript, and a few thin files that hand the engine what is
its own. Cake Adventure (`shauni/src/cake`) is the full example; the paths below in brackets are its.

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
  `compileWasm` and `loadWasm(built, imports?)` (`apparatus/tools/asc/wasm`). Builds are kept in the system's
  temporary folder by a hash of every source they could read, the engine's included. A game of plain AssemblyScript
  written before the engine is built as it was with the plugin's `asc` (and `buildWasm`'s) flags: `math: 'asc'` (asc's
  own Math, no EngineMath), `runtime` (`stub`, `minimal` or `incremental`), `bindings: 'none'` (the page gets
  `wasmUrl` alone and instantiates with its own imports) and `noAssert`. asc reads an `asconfig.json` in the root on
  its own, so such a game keeps its flags here and has none.
- **check-asc for a game**: `checkAsc({ root, base, folders, hostOnly, label, args })`
  (`apparatus/tools/asc/checkAsc`), which names only the game's files as entries.
- **Lint for a game**: a module whose default export is `dialectPlugin(folder, scope)`
  (`apparatus/tools/lint/dialectPlugin`), listed in the game's `jsPlugins`; its layers as a `LayerTable` checked by
  `breachesIn` (`apparatus/tools/lint/layerRules`), which resolves `apparatus/<path>` as `engine:<path>.ts` so its
  table can say which of the engine each folder may use.
- **The wasm entry** is a file of the game's (`sim/host/wasm/entry.ts`) that builds its world from a setup and
  exports what `WasmCoreExports` (`runtime/WasmHost.ts`) lists beside its own calls: the memory, `__collect`, `between`,
  the wire's texts and the sprite list. Its records cross through `sim/host/wasm/WireWriter.ts` and come out of
  `runtime/WireReader.ts`; the page's host is a `SimHostCore` (`contract/host/`) over a `WasmHost`
  (`app/wasm/WasmSim.ts`), the tests' a `SimHostCore` over a `LocalHostCore` running the same rules as TypeScript
  (`sim/host/LocalSim.ts`). A step-by-step comparison of the two (`app/wasm/differential.test.ts`) is the proof they
  agree.
- **Game slots.** A game's and its modules' components sit in the game's own slots on an entity
  (`components.game`, a subclass of `GameSlots`, `sim/core/components/GameSlots.ts`) with a typed field for each kind
  it has, read with one downcast. A module's component goes in through `components.toGameSlot(this)` from its `build`,
  answered by the game's `take` (by `instanceof`); a module that reads a slot names the slots it needs as an interface
  the game's subclass implements, and takes a `SlotsOf<ItsSlots>` the game writes. A numeric `Entity.kind` (the game's
  own enum) sits beside the frozen `type` string.
- **Debug shapes.** `Component.drawDebug(debug)` and `Entity.drawDebug(debug)` fill a `DebugShapeList`
  (`contract/frame/DebugShapeList.ts`: circles, dots, boxes, lines, cones, markers and labels in world units, each in a
  colour and alpha; markers are filled squares) when the game's debug view is on; the client draws it with
  `drawDebugShapes(ctx, shapes)` (`client/debug/DebugOverlay.ts`) from its `DebugLayers.drawWorld`. A `Collision` draws
  its shape, yellow if it touched something this step (`isTouching`, cleared by `CollisionSystem` before it tests
  anything) and red if not; an `AI` draws what its mind's
  `IAI.drawDebug` draws.
- **The debug view.** `shell.showDebug(layers)` lays a `DebugOverlay<F>` exactly over the game's canvas (the same
  pixels, size and place on the page, fitted again on each resize), on a plain 2D context: a debug view is a picture
  painted for a person, the one place outside the paint worker where the engine draws with a 2D canvas.
  `DebugLayers<F>` has `drawWorld(ctx, textures, frame)`, under the camera's matrix with the shake, and
  `drawScreen(ctx, width, height, textures, frame)`, in CSS pixels (a game's perf readout, its labels).
  `showDebug(null)` takes it off. The engine has no console commands: a game that wants `window.debug`-style
  commands (teleport, no-clip, select an entity) writes them over its own host.
- **Touch and sound.** `new TouchController(element, signal)` (`client/input/TouchController.ts`) is a thumb stick:
  a touch coming down where `takesTouch` declines starts it, and it adds to the frame's stick (movement only; it aims
  nothing and holds no action). Sound is `new AudioMixer(settings)` (`client/audio/AudioMixer.ts`, a
  `MixerSettings`): effects played by name (`play`), a main music track cross-faded from one file to the next
  (`startMusic`, `setMainTrack`), layers over it (`addLayer`), a muffle (`setMuffled`), a remembered mute
  (`muteKey`, `setMuted`), and `suspend`/`resume` with the game. Its context is made on the first `unlock()`, which
  must come from a tap or a key.
- **Nothing allocated each step.** A signal's `emit` allocates nothing (it copies its listeners only when one starts
  or stops listening as it hears). The tile map's `chunksNear`, `openFloorNearInto` and `randomOpenFloorNearInto`
  write into lists and vectors kept by the map or the caller; `openFloorNear` and `randomOpenFloorNear` still hand back
  new ones, for what isn't on the step's path.
- **Streaming chunks.** `new ChunkStreamer(seed, generate, options?)`: a `ChunkStreamerOptions` says how many chunks
  an `update` loads (`loadsPerUpdate`, 1 unless said), whether its first `update` loads all round the focus at once
  (`loadsAllAtFirstUpdate`), and what makes the chunks (`maker`, a `ChunkMaker` whose `recycle` is handed each chunk
  once it has unloaded and been heard going, for a game that pools them). The engine keys its chunks by
  `chunkId(cx, cy)`, a number, in the sim and on the page alike (`ChunkBitmaps`' `ChunkPicture.key`, `at`,
  `isPictured`, `wasChanged`, and `floorInView`); a sim chunk's `chunk.key` is still `chunkKey`'s `"cx,cy"`, the text
  saves and hashes keep (a door's saved key, a pickup's, a game's own).
- **Spawning by chunk.** A `ChunkSpawner<D, S>` (`sim/world/ChunkSpawner.ts`) sets out a thing from a pool at each
  of a chunk's spawns as it loads and takes them up as it unloads, remembering the game's `S` of each spawn under
  `spawnKey(cx, cy, index)` (a whole number, exact in both builds) so it comes back as it was left. A game extends it
  per kind of thing: `spawnCount`, `fit`, `remember`, and `skips` if some spawns stay empty; `listen(chunks)` starts it.
- **Options on kernel pieces.** `Movement.normalises`: any push is full speed (half a stick moves as fast as a whole
  one) and `direction` is left as set. `Door.pushesOutOf(doorway)`: shutting a door (`close(closer)`, `toggle(user)`)
  puts whoever shuts it just clear of the doorway first. A `DoorSpawnerOptions` has every door of a spawner
  toggle when used (`togglesWhenUsed`), push its closer out (`pushesCloserOut`) and snap open and shut with no
  swing (`snaps`, Door.snaps).
  `Camera.followsOncePerUpdate`: the view eases one whole 60 Hz step each update, whatever `dt` is.
  `new DrawOrderSystem(true)`: kept in layer order as entities are added (first added first within a layer) and never
  sorted again. `Vector.distanceTo` measures by `Math.hypot`, as games that ported from it expect to the last place.
- **Combat** (`combat/sim/`): `Health` (it dies once, `died`, until `set` revives it), `Damage` (a value and a
  cooldown) and `DamageCollisionBehaviour` (hurting by touch: the game gives each kind of hurt a number of its own in
  the bodies' `CollisionBehaviourList`, dominant on the hurter, passive on the hurt). Its components go in the game's
  slots; the game's GameSlots implements `CombatSlots`.
- **Sprite animation** (`animation/sim/`): `SpriteAnimator(material, data)` shows a `SpriteAnimationData`'s frames
  (a sprite reference and how long each shows, looping or played once) on the entity's Material; the game's slots
  implement `AnimationSlots`. Time loops through `remainderOf` (`contract/math/remainder.ts`), JavaScript's `%` to
  the bit in both builds.
- **The bench** (`bench/`, optional): the engine's stress scene, which a game reaches from its own entry with its own
  picture. `new BodyBench(width, height, startX, startY)` (`bench/sim/BodyBench.ts`) adds boxes at one spot
  (`addBodies(count)`), pushes them apart through the collision system (`update(dt)`) and writes where they are into
  a `BodyFrame` (`writeFrame(frame)`, `bench/contract/BodyFrame.ts`: each body's middle, two numbers a body, its
  room grown as bodies are added). `new BodyDrawing(bodies, picture, width, height, look?)`
  (`bench/client/BodyDrawing.ts`) is a world drawing of one picture per body; `new BodyRamp(add, options?)`
  (`bench/client/BodyRamp.ts`), once `start()`ed, adds `perAdd` bodies every `everyMs` on the page's timers until the
  frame rate, averaged over each 64 frames it is told of (`frame(seconds)`), falls to `keepsAbove` (`BODY_RAMP`: 10,
  200 ms, 56); then it stops and says how many it carried. The game wires them as a `ShellHost` of its own: its `step` updates the bench, its
  `frame` writes the bodies, and the drawing is registered on the shell's renderer.
- **Lit floors** (`client/chunks/`): a piecework job may paint a companion `plane` (normals) beside its picture; it
  comes back as the `FloorAnswer`'s `plane`, and such a floor is held whole as it comes, its plane copied in beside it
  (`DrawExecutor.hold`), so the lit look shades it by its normals. A floor with no plane streams as before.
- **The gamepad** (`client/input/GamepadController.ts`): the first pad's left stick added to the frame's stick, its
  right stick as the aim (`AimSource.GAMEPAD`, a quarter of the view's shorter side round the player), and its buttons
  as the actions bound to `Button0`, `Button1`...; a dead zone of 0.3 unless said.
- **Workers.** The game owns each worker's entry file, a thin file that loads the prelude first, then what it needs,
  then calls the engine: its chunk worker is `runMakerWorker(instantiate)` (`runtime/makerWorker.ts`) with its own
  `virtual:<game>-wasm` (`app/wasm/makerWorker.ts`); its paint worker loads every art module, then
  `runPaintWorker({ storeName, isStorable, everyStorable, onFontsLate })` (`client/paint/runPaintWorker.ts`;
  `app/paint/paintWorker.ts`). Art is registered by name, `art(name, fn)` (`client/paint/artRegistry.ts`), so a
  picture's request is plain data either thread can make.
- **Painters.** The game's drawings are a numeric enum; a `Painters<F>` (`client/render/Painters.ts`) holds a painter
  for each, in the world or on the screen, each adding to the frame's draw list from the game's frame `F` (which
  extends `FrameCore`). A painter never touches a canvas: it asks for pictures by request and draws what is ready.
- **Lighting** (`lighting/client/HdrLighting.ts`): lights drawn in high dynamic range, a light step said first in the
  frame (`lighting.light(list, frame, isLit)`: every light's fan into `rgba16float` targets, each light's shadows marked in
  a stencil with its own number so two never darken one spot twice, glows, the remembered chunks' masks, then two blurs
  at half size, softer away from the player), sprites drawn with its looks (`ids.litLook`: shaded per light by their
  companion planes' normals; `ids.inSightLook`: faded by what's in sight too), and a composite step after them
  (`lighting.composite(list, frame)`: the frame tone mapped through a doubling multiply, and the warm glow added). The game
  installs it on its executor (`lighting.install(executor)`, with step and look numbers of its own), hands it its taste
  (`HdrLightingOptions`) and a falloff picture, and reads its frame's lights to it through `LightFrame` (typed arrays at
  offsets, read where they lie): a `RecordLightFrame` (`lighting/client/RecordLightFrame.ts`) over the sim's
  `LightFrameRecord`, with the game's own `MemoryMaskPictures` for the remembered chunks' masks (one R8 data picture per
  mask id, copied again when its version moves on). Lighting off draws no light, and the looks draw sprites as they are.
- **Lighting's tiers** (`lighting/client/Lighting.ts`). A game holds its lighting as a `Lighting` and calls it the same way
  whichever tier it made: `install(executor)` once, then each frame `light(list, frame, isLit)` first (once its world space
  is begun), its sprites `.look(lighting.ids.litLook)` (or `ids.inSightLook`), `composite(list, frame)` on a lit frame,
  then what's added over the lit frame. Switching tier is making the other object; both read the same `LightFrame`.
  - *Tier 2*, `HdrLighting`: above.
  - *Tier 1*, `LightMap` (`lighting/client/LightMap.ts`): cheap enough for a phone, the draw list's own commands and no
    pipeline of its own. `light` draws a light map (a `DrawTarget` a pixel per `texel` of the world, kept to whole texels
    as the view moves, cleared to the `darkness`): each light's fan, its visibility polygon read from the frame's fan
    triangles, a fade in its colour from its middle to nothing at its radius (`list.fan`; or the game's picture of its
    pool, `lightMap.pools`, by `list.fanOf`), clipped to the polygon and added (or laid over: `lightBlend`).
    `composite` multiplies the map over the frame (`Blend.MULTIPLY`) and adds each glowing light's glow (its fan in its
    glow colour). Its looks are the executor's own (`ids` are 0): the map shades sprites drawn as they are. A game makes
    it with its taste (`LightMapOptions`: `darkness`, `texel`, `lightBlend`, `mostLights`, `drawsUnfannedWhole`) and the
    frame's size in the units its world space maps into (`LightMapView`, read each frame: the light map covers that
    over the zoom from the frame's view), and may draw its own shading into the map under and over the lights
    (`lightMap.layers`, in world units). Bodies' shadows, the remembered chunks, a cone's soft edge and the dimming of
    lights out of sight are tier 2's alone.
- **Lighting's sim half** (`lighting/sim/`). The game's `GameSlots` subclass implements `LightSlots`
  (`{ light : Light | null; flicker : Flicker | null; shadowCaster : ShadowCaster | null }`, `lighting/sim/LightSlots.ts`):
  its `take` puts each in its field, as `Light`, `Flicker` and `ShadowCaster` go in through `components.toGameSlot` from
  their `build`. It writes a `SlotsOf<LightSlots>` (`return components.game as MySlots`) and hands it to the
  `LightingSystem` and the `LightFrameBuilder`. Then: a `new LightField(tileMap, masks?)`; a
  `new LightingSystem(field, slots, camera?)` scheduled with its systems (each step it hands the field the lights that shine
  and reach the view, at most `MOST_LIGHTS`); `field.update(dt)` after it (a light's visibility polygon is worked out
  only when it moved, turned, changed radius or the tile map's version moved on; a sight light's is revealed on the
  masks); and each frame `builder.build(field, entities, masks, camera, focus)` (or `builder.unlit(camera, focus)`),
  whose `LightFrameRecord` the game hands its client (as it is in the TypeScript build; read from memory by its host in a
  wasm build). Shadows are cast by every caster among `entities` that is on, from every light but a sight light. A
  `Light`'s `drawArea` draws its rays and outline (cyan for sight, orange otherwise); `LightField.drawDebug` draws every
  light's and `LightingSystem.drawDebug` every light it lit. A `Light` draws nothing in its entity's `drawDebug`, so a
  game drawing its entities and then its lights draws each light once. Lights are made by the game, each kind its own: the module has no content.
- **Chunk masks** (`masks/sim/ChunkMasks.ts`). `new ChunkMasks(chunks, pixelSize?)` listens to a `ChunkSource`: a mask of
  bytes per chunk that's been marked (`size` pixels a side, 96 at the default 7 world pixels a pixel), kept while its
  chunk is unloaded and given back when it loads. `reveal(points, floats)` marks a polygon on the loaded chunks it
  reaches (each mask reached moves its `version` on); `inView(camera, out)` lists the masks of loaded chunks in view,
  each with its chunk's top left (`left`, `top`) and an `id` for a client's picture, into the caller's list, in the
  order of the source's `chunks()` (a `ChunkStreamer`'s own list; a `StaticChunkSource` hands back a copy, so a game on
  one allocates there each frame). It reads no slots. Lighting reveals what sight lights see on it; a game may mark it
  with polygons of its own too.
- **Renderer hooks**, for a module that draws with WebGPU itself (`lighting/`'s `HdrLighting`):
  - *Custom steps.* `list.custom(kind, payload)` (`client/render/draw/DrawList.ts`) is a step of the frame the module
    records itself, played by what the executor was extended with for its kind, `executor.extend(kind, pass)`
    (`client/render/gpu/CustomPass.ts`): `pass.setup(device, format)` now and on each new device after a loss,
    `pass.encode(encoder, context)` in the step's place, with the frame so far (`context.frameView`), its format and size,
    the space the step was said in, the picture lookup and the frame's counts. Said first, a step comes before the frame
    is cleared (targets of its own for later draws to read); said later, it may draw onto the frame with its own blend.
    The payload's `logLine()` is what `drawLog` pins. `executor.onDeviceRebuilt(device)` is told after a loss once all
    of that is made again. Tested with `client/testing/fakeGpu.ts` (a device that records passes, pipelines, draws and
    writes; `fakeGpuDevice()` with `loseDevice()`).
  - *Looks.* `executor.addLook(n, look)` (`client/render/gpu/SpriteLook.ts`) draws every sprite said with `.look(n)` by the
    module's own pipelines (`look.pipeline(blend, format, stencil)`, made to fit the executor's instances and bind groups
    0 to 2, `look.setup(device, layouts)`) and whatever it binds from group 3 on (`look.bind(pass)`): sprites and floors
    lit by a module's lights. A batch breaks where the look changes. Every sprite's instance carries the cosine and sine
    of its turn on the frame (`InstanceAt.C2` + 1, + 2), for a look that turns what it reads (normals).
  - *Target options.* `new DrawTarget(width, height, clear, { format: TargetFormat.HALF_FLOAT, stencil: true })`: a
    target in `rgba16float` (sums past 1) with an 8-bit stencil cleared each time it's begun. The executor's pipelines are
    made the first time they're needed for each (pipeline, blend, format, stencil); the canvas's at once, as before.
  - *Companion planes.* `texture.plane` (`client/render/Texture.ts`, a `PlaneSource`: normals) is copied in beside its
    picture at the same place, in the atlas (its own pages, made only once a picture has one), in a big picture's own
    texture, and with a held picture (`executor.hold(picture, free, plane)`: a floor's normals). A plane is copied as it
    is, not premultiplied and with no colour conversion; a look samples it as it likes (to the pixel, for normals).
    Group 1 binds it beside the picture (binding 1); a picture with none binds a flat normal, and its instance says so
    (`InstanceAt.C2` + 3 is 1 only for a picture with a plane). From the paint worker, a request whose pictures have planes
    comes with a plane sheet beside its sheet, each plane at its picture's place (`PaintedSheet.planes`,
    `SheetPicture.hasPlane`); such a sheet is never stored. A plane on a sheet is drawn on a 2D canvas, which keeps
    premultiplied pixels: only its wholly see-through (all zero) and wholly opaque pixels come through exactly, which is
    what a normal map has.
  - *Image files.* `imagePictures(url, frames, planeUrl?)` (`client/paint/artRegistry.ts`, `imageArt.ts`) are an image
    file's frames as pictures, `{ art: 'image', args: [url, frames, planeUrl?] }`: a frame table of `[x, y, width, height]`
    (`frameGrid` cuts a sheet of animation frames), each as big in the world as in the file, with the plane file's pixels at
    the same place as its plane. The files are decoded once where pictures are painted, as they are (no colour conversion,
    not premultiplied): the paint worker decodes the page's list (`new WorkerPainter(worker, resolution, fonts, now,
    images)`) before it paints anything; a page painting its own calls `loadImages(urls)` first. A game's own art painting
    from a file (a tile sheet cut up, normals worked out from colours) has it decoded the same way with `imageOf(url)`.
  - *Entities lying flat.* `renderer.turnedEntities` (`client/render/Renderer.ts`) is a drawing of every sprite lying
    flat and turned by its facing (`lieTurned`: centred on its point, `liftY` ahead of it, turned by spin and tilt), in
    place of `flatEntities` and `standingEntities` for a top-down game; `renderer.turnedLook` draws them with a module's look.
  - *Data pictures* (`client/render/draw/DataPicture.ts`) may be one byte a pixel (`{ format: DataFormat.R8 }`, an `r8unorm`
    texture: a mask) and may keep their pixels elsewhere (`{ pixels: () => view, version: () => n }`): read afresh each time
    the version moves on, so a view over a wasm module's memory works however the memory grows, and so does the array the
    rules write when they run as TypeScript.
  - *Waiting for pictures.* `executor.pictures` reads back the `PictureGate` the shell gave it (the paint worker's
    supply); `PictureSupply.whenReady(textures)` resolves once all of them have come (or can't), and the shell's
    `waitsForPictures` option holds play on it.
- **The shell** runs the page: see "Writing a game on the shell".
- **Dev pages** are thin files too, each loading the prelude and the engine through one module graph and calling
  `runDrawGallery`, `runPainterGallery` (the game's poses, `client/poses/Pose.ts`) or `runPaintCheck`
  (`client/devPages/`; `app/drawGallery.ts`, `app/painterGallery.ts`, `app/paintCheck.ts`). A game with lighting may add
  `runLightingTiers({ hdrCanvas, lightMapCanvas, grey })` (`lighting/client/devPages/runLightingTiers.ts`): one small
  room and one `LightFrame` lit by `HdrLighting` on one canvas and by `LightMap` on the other, drawn by the same function
  through `Lighting`; done when `window.lightingTiers.done`.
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
- `look` (optional): the renderer's look (`RendererLook`: the background the world is filled with, the shadows, the
  shake); the engine's default if not given.
- `waitsForPictures` (optional): play waits for every sprite the host says ahead as it's attached (its first
  `spritesAhead`): the loop's frames do nothing until they've all come, and `shell.picturesIn` resolves then. For a game
  with no curtain that must not show a frame with a picture missing.
- `hitches` (optional): the meter each frame is timed into. The shell sets its `memory` line; a game adds its own
  lines (`gpuLine`, `workerLine`) and counts (`chunksMade`, from `stepped`). Any other number a game keeps for the
  readout (entities, collision pairs, lights, draw calls) is a counter: `hitches.addCounter(name, read)`, read once as
  each frame finishes, its last value `hitches.count(index)` (with `counterCount` and `counterName(index)`) and in
  `report().counts`.

A game draws with WebGPU passes of its own as drawings on the renderer, at the layers it chooses, before and after the
sprites. A HUD in HTML needs nothing of the shell, which paints only its canvas; a game with no saves
simply has none (the shell never stores anything); a game with no streamed floors leaves out `floors`, and has no
curtain. The shell's tests (`client/shell/GameShell.test.ts`) run it with no GPU: a fake executor and a fake host.

What a game still writes for itself, though another game would want much of it (Cake Adventure's, each tied to its
frame or rules today): drawing the chunks' floor pictures (`client/draw/FloorLayer.ts`, which knows the underworld
zone) and the composition of its world layers (`app/ShellLayers.ts`); its words as pictures and its glyph sets
(`client/draw/textPictures.ts`, `glyphSets.ts`: the engine's `TextPictures` and `GlyphSet` as module singletons
registered under the game's art names); the debug view's shapes (`client/views/debug/DebugView.ts`); the zoom and UI
scale for a screen size (`client/draw/uiScale.ts`, its view's rules, handed to the shell as `ShellView`); and its
re-exports lint rule (`tools/lint/reExports.ts`).

## Guards

What proves a change changed nothing. None is ever regenerated or edited to make it pass; a change meant to move one
regenerates only what it means to, and says why in its commit.

- **The engine's own**: `npm test`, `npm run check-asc`, `npm run lint`, `npx tsc` (see "Checks").
- **A game's goldens** run the engine's code as the game uses it: Cake Adventure's generation, play, save and
  draw-list goldens, `frameIsPure`, `drawingOrder`, `picturesHaveRequests`, its `check:asc` and `check:wasm` (the two
  builds step by step). Its draw-list golden runs a harness wired as `CakeGame` is (`app/testing/drawHarness.ts`), not
  `CakeGame` itself; the shell is proved by the next two.
- **Pictures**: drawShots (`--against` an earlier run: each picture to the pixel) and paintCheck (the worker against
  the page, every picture). A scenario can come out a frame or two behind under load (the curtain held the game still
  while its floors were late): run one that differs again alone before believing it.
- **Frozen while games depend on them**: class names, `Entity.type` strings, and `ChunkData` and `ChunkDoor` field
  names and defaults, which saves and goldens hash.

## Known leaks

What in the engine still knows a game:

- **`ChunkDoor`'s `gate`, `secretRoom` and `switchAt`** (`contract/world/chunk.ts`) are Cake Adventure's: a door on a
  locked gate between zones, a secret room's door and its switch. They stay because the chunk records cross the wasm
  edge and are hashed by its goldens, and their names and defaults are frozen. A game with no such doors leaves them at
  their defaults (`NO_GATE`, false, none).
- **`ChunkData.zone` and the room's zone** (`contract/world/rooms.ts`): which look a chunk or room has. Generic enough,
  but named for Cake Adventure's zones.
- **`SimHostCore`'s comments and `begin()`**: `begin()` returns whether "the controls help bar" is wanted, and
  `isPlaying()` is documented as "Dudu not yet found"; `resize` speaks of the house. The surface is generic; the words
  are Cake Adventure's. The shell takes the narrower `ShellHost`, which has none of them.
- **`Unlisted.POSED`** (`client/paint/pictureRecords.ts`) is the kind of picture for Cake Adventure's monster rig, whose
  whole picture is never painted; the idea (a rig drawn by its parts) is general, the name and reason are its.
- **Defaults sized for Cake Adventure**: `AtlasBudgets` (from a long tour of a house; a game sets its own through
  the shell's `budgets`), and comments across `client/render/gpu/` that reason about houses and zones.
- **Fixed sizes**: tiles of 42 pixels, chunks of 16 by 16 tiles, steps of a tenth of a second.
- Tests and the lint fixtures use Cake Adventure's names as sample data; that is deliberate and harmless.

## Before publishing

The engine is used today as a path (`file:../apparatus`), and some of it relies on that:

- **The name is taken.** `apparatus` is an unrelated package on npm already; publishing needs a scoped name
  (`@<scope>/apparatus`), and every `apparatus/<path>` import in a game changes with it.
- **Peer dependencies**: `assemblyscript` pinned to `0.28.20` (the dialect is checked against that version, and
  `tools/asc/lib/engineMath.ts` against its library) and `vite` `^8` (the plugin). Vitest and oxlint are a game's own
  choice; the lint plugins need oxlint's JS plugins.
- **CI checks the engine out from GitHub.** The engine is at `github.com/techmatt101/apparatus` (public). Both games'
  workflows check it out beside themselves (`actions/checkout` with `repository: techmatt101/apparatus`,
  `path: apparatus`); if the repository is ever made private they need a read token as a secret (the commented
  `token:` line), and `ref:` should be pinned to the engine commit a game was checked against if `main` moves ahead
  of it. The workflows then run
  `npm ci` in the engine (its tools import assemblyscript and vite from its own `node_modules`) before the game's
  install.
- **The tools under `tools/drawShots` and `tools/paintCheck`** are `.mjs` and exported as they are
  (`"./tools/*.mjs"`); they need a Chrome installed and drive it through its DevTools port.

- Its tools (`tools/asc`, `tools/vite`, `tools/lint`) are `.ts` files that Node runs by stripping their types. Node does
  that only for a file outside `node_modules`: it works because the link's real path is outside. A published package
  would need them compiled to JavaScript, or a loader.
- `exports` maps every `apparatus/<path>` to `<path>.ts`: a game compiles the engine's sources itself (asc needs them as
  sources anyway). A published package would keep that, but should say which paths are its API.

## Licence

MIT. See [LICENSE](LICENSE).
