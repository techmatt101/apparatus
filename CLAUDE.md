# apparatus

An engine for top-down 2D games: a simulation in the AssemblyScript dialect (compiled to WebAssembly for the page, run
as TypeScript by the tests), a WebGPU client, and the page round a game (`client/shell/GameShell.ts`). Read `README.md`
first: its layout, rules, the dialect, how a game is wired, the guards and the known leaks.

Its games are Cake Adventure (`../shauni/src/cake`, branch `apparatus`, the first and the proof) and ZombieShootdown
(`../ZombieShootdown`, branch `apparatus-port`).
A change here is a change to both.

## Commands

- `npm test`, `npm run check-asc`, `npm run lint`, `npx tsc`: all must pass before a commit (README, "Checks").
- Then, in `../shauni`: `npm run check -- --all`, `npm run lint`, `npm run check:wasm` (whose one known failure, house
  2024 at step 2274, is the baseline's), `npm run build`. For anything under `client/`, `runtime/` or the tools, also
  drawShots and paintCheck there against the baseline in `.baselines/cake/` (on this disk only, gitignored), with
  `npx vite` running in `../shauni`: `node tools/paintCheck/paintCheck.mjs http://localhost:5173` and
  `node tools/drawShots/drawShots.mjs http://localhost:5173 --out <folder> --against .baselines/cake/drawShots/<part>`
  part by part (`.baselines/cake/drawShots.sh`). A scenario that differs is run again alone before it is believed.
- ZombieShootdown (`../ZombieShootdown`, branch `apparatus-port`, linked as `link:../apparatus`): `pnpm check` and
  `pnpm build`; for anything it draws, its capture tool (`../ZombieShootdown-baseline/capture/capture.mjs`, 13 scenes,
  `--against` the baseline's `shots/run1` or an earlier run of yours). Its README says what each scene's expected
  difference from the baseline is. Don't run its captures while cake's drawShots runs: the load moves cake's shots.
- Commit here first, then the matching commit in each game that needs one, naming this one.

## Rules

1. **Never regenerate or edit a guard to pass**: a game's goldens, fixtures, pinned tests or the baseline. Class names,
   `Entity.type` strings and `ChunkData`/`ChunkDoor` field names and defaults are frozen.
2. **No order changes.** A step that would change the order of updates, draws, picture requests or random draws is not
   taken: find another cut, or leave it in the game and say so.
3. **Imports.** Engine files import each other by relative path. Games import the engine only as `apparatus/<path>`.
   No tsconfig `paths`, no Vite alias, no barrel files or re-exports. The engine's layers table is
   `tools/lint/engineLayers.ts`, held by `npm run lint`.
4. **Layers.** Core (`dialect/`, `contract/`, `sim/`, `runtime/`, `client/`) never imports an optional module; a module
   imports core and, sparingly, other modules. `contract/` imports only `contract/`; `sim/` imports `sim/` and
   `contract/`; `client/` imports `client/` and `contract/`.
5. **Nothing in the engine names a game.** No game's names, words, art or rules; a record a game needs more of is
   extended through an interface or a field of the game's own. Add nothing to the README's "Known leaks"; take from it.
6. **No magic strings, and a 2D canvas only where pictures are painted** (`apparatus/no-magic-strings`,
   `apparatus/no-canvas-2d`, their tables in `tools/lint/engineTables.ts`). A new exception or place says why; the
   lists only shrink.
7. **The dialect.** `sim/`, `contract/` and every module's `sim/` and `contract/` are written so asc 0.28 compiles
   them as well as TypeScript (README, "The dialect"). Every engine file must compile whole with asc.
8. **Seams for games.** A record that crosses the wasm edge is extended through an interface, never a base class (asc's
   bindings copy only classes with no base). A base class the engine offers creates no entity and draws no random
   number in its constructor, and changes no construction, update or draw order.
9. **Public API is documented.** Every export a game uses has a doc comment saying what it is for; a hook says when
   it is called and in what order.
10. **Browsers are headless and muted.** Any browser started (the tools' `chrome.mjs` does it) is headless with
    `--mute-audio`, never a visible window. Kill every browser and dev server you started before you report.
11. **Push only when the owner asks.** Commit locally on `main` (the remote is `github.com/techmatt101/apparatus`); no PR unless asked, no `--no-verify`, no history rewritten.
