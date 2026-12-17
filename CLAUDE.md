# apparatus

An engine for top-down 2D games: a simulation in the AssemblyScript dialect (compiled to WebAssembly for the page, run
as TypeScript by the tests) and a WebGPU client. Read `README.md` first.

It is being extracted from Cake Adventure (`../shauni/src/cake`) step by step. Until it is done, Cake Adventure's
guards are the proof that nothing changed: its generation, play, save and draw-list goldens, `npm run check:asc`,
`npm run check:wasm`, `frameIsPure`, `drawingOrder`, `picturesHaveRequests`, its lint, `tools/paintCheck`, and
`tools/drawShots --against` the baseline in `.baselines/cake/` (on this disk only). None is ever regenerated or edited
to pass. Class names, `Entity.type` strings and `ChunkData`/`ChunkDoor` field names and defaults are frozen.

## Commands

- `npm test`, `npm run check-asc`, `npm run lint`, `npx tsc`: all must pass before a commit (README, "Checks").
- Then, in `../shauni`: `npm run check -- --all`, `npm run lint`, `npm run check:wasm` (whose one known failure, house
  2024 at step 2274, is the baseline's), `npm run build`. Commit here first, then the matching commit there naming
  this one.

## Rules

1. **Imports.** Engine files import each other by relative path. Games import the engine only as `apparatus/<path>`.
   No tsconfig `paths`, no Vite alias, no barrel files or re-exports. The engine's layers table is
   `tools/lint/engineLayers.ts`, held by `npm run lint`.
2. **Layers.** Core (`dialect/`, `contract/`, `sim/`, `runtime/`, `client/`) never imports an optional module; a module
   imports core and, sparingly, other modules. `contract/` imports only `contract/`; `sim/` imports `sim/` and
   `contract/`; `client/` imports `client/` and `contract/`. Nothing in the engine names a game.
3. **The dialect.** `sim/`, `contract/` and every module's `sim/` and `contract/` are written so asc 0.28 compiles
   them as well as TypeScript (Cake Adventure's README, "The dialect"). Every engine file must compile whole with asc.
4. **Seams for games.** A record that crosses the wasm edge is extended through an interface, never a base class (asc's
   bindings copy only classes with no base). A base class the engine offers creates no entity and draws no random
   number in its constructor, and changes no construction, update or draw order.
5. **Never push.** Commit locally on `main`.
