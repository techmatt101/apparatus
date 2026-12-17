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
| `dialect/` | The dialect's ambient names (`i32`, `u32`, `f64`...) for TypeScript, and `prelude.ts`, their JavaScript |
| `contract/` | Dialect records both sides share: maths, the world's measures and chunk records, the frame core, input, the host's wire |
| `sim/` | The dialect core: entities, components, systems, levels, geometry, utilities, the camera, input, tile maps and chunk streaming, the feature kernel, the host core and the wasm kit |
| `runtime/` | TypeScript that runs a game's wasm build: the wasm host, the wire reader, the chunk worker |
| `client/` | TypeScript, WebGPU only: the draw list and its executor, the picture pipeline and paint worker service, floors, the shell, input devices, audio, the platform, debug views, test support |
| optional modules | `mapgen/`, `nav/`, `save/`, `doors/`, `pickups/`, `throwables/`, `characters/`, `combat/`, `animation/`, `dialogs/`, `tutorials/`, `speech/`, `particles/`, `masks/`, `lighting/`: each with the `sim/`, `client/` and `contract/` it needs |
| `tools/` | The asc build and check, the Vite plugin, the lint plugins and the engine's layers table, `drawShots`, `paintCheck` |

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

- npm: `"apparatus": "file:../apparatus"`; pnpm: `"apparatus": "link:../apparatus"`.
- Every TypeScript program that reaches the engine's dialect files needs `verbatimModuleSyntax: false` and
  `noUnusedParameters: false`.
- The prelude (`apparatus/dialect/prelude`) is the first import of the page's entry, of every worker that runs dialect
  code as TypeScript, and a vitest setup file.
- The game owns its worker entry files and dev pages, each a thin file calling engine functions.
