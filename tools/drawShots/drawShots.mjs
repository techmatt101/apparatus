// Draws everything a game draws in headless Chrome under WebGPU, fails on any error, and writes a screenshot of each;
// given the folder of an earlier run (--against), it compares each screenshot with the one of the same name there. A game
// runs it from a thin script of its own, `runDrawShots(config)`, which names its pages, how its page shows the game, and
// its scripted scenarios. Starts no server: give it the base URL of a running `npx vite`. It starts a headless, muted
// Chrome of its own (or attaches to one with --attach) and writes <name>.png into --out:
//
//   node <the game's script> http://localhost:5173 --out <folder> [--against <earlier folder>] [--threshold 16]
//        [--only gallery|game|painters|scenarios] [--part <part>] [--pose <words>] [--scenario <name>]
//        [--port 9333] [--attach] [--steps 90] [--keep-device] [--keep-going]
//
// What it draws:
// - the draw gallery (`config.drawGallery`, `runDrawGallery`'s page: every command and option), `gallery.png`;
// - the game on a fixed frame, at each of `config.games`, each losing its GPU device part way (`device.destroy()`,
//   unless --keep-device), so the frame shot is drawn on the device made in its place: `<name>.png`;
// - the painter gallery (`config.painterGallery`, `runPainterGallery`'s page: each painter's poses from hand-made
//   frames), a part at a time (every part, or --part's; --pose <words> for only the poses with them in their names, the
//   first in the page's corner): `painters-<part>.png`;
// - the game's scripted scenarios (`config.scenarios`; --scenario <name> for one), a screenshot at each moment they shoot.
// Every page has Math.random seeded and its clock stepped by hand (harness.js), and each screenshot is of the game's frame
// alone (the debug view's canvas and `config.hide` hidden), so a run draws what the run before it drew, to the pixel.
// Don't change files while it runs: the server reloads the page, and the run fails with "Inspected target navigated or
// closed". Under load a scenario can come out behind (a curtain held the game still while its floors were late): run a
// scenario that differs again alone before believing it.
//
// It fails (exit 1) on any page error, console error, uncaught exception, WebGPU validation or uncaptured error, or shader
// compilation message. A part that throws (a scenario that never gets where it's going) stops the run, unless --keep-going:
// then it is reported with the rest, and the run goes on to the next part (the gallery, the game, each painters' part and
// each scenario are parts), so one broken scenario doesn't hide the others' pictures.
//
// To hold a change to drawing against the commit before it: run this on the commit before into a folder, then on the change
// with --against that folder. For each screenshot it says the share of pixels differing by more than the threshold (on any
// channel, 0 to 255), the worst difference, and how many of those are away from any edge (where neither picture changes
// sharply: antialiasing shows only along edges), and for the painter gallery the same pose by pose; for each that differs at
// all it writes against/<name>.png, the earlier picture, this one and their difference side by side (black where alike, grey
// where within the threshold, red where beyond it on an edge, yellow where beyond it away from one). A difference is
// reported, not failed: whether it's meant is for whoever made the change to say. Each run also writes shots.json (each
// screenshot's camera and the painter gallery's cells), which --against reads beside the earlier pictures.
//
// The game's page must show the game as `config.game.handle` (an expression on the page) once `config.game.ready` is true,
// with `gpu` (its `GpuExecutor`: `counts`, `shaderMessages`, and `gpu`, its `GpuDevice`, with `device`, `rebuilds` and
// `uncapturedErrors`), `frame` (the frame last painted, with its `camera`) and `hitches` (its `HitchMeter`).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Chrome } from './chrome.mjs';
import { readPng, writePng } from './png.mjs';

/** A pixel is on an edge where its picture changes by more than this to a neighbour. */
const EDGE = 48;
const HARNESS = readFileSync(new URL('./harness.js', import.meta.url), 'utf8');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * A scenario's steps as data, played in order (see `runDrawShots`' scenarios): `frames` to step (with `key` held down
 * through them, as a keydown and keyup on the window; `quick` for a shorter wait between each 30), `until` (with `most`)
 * to step a frame at a time until an expression on the page is true, `shot` to take the moment's picture. A step may also
 * name any of the game's own `actions` (each `(driver, value)`, run first, in the order the actions are listed). The GPU's
 * device is lost after the first step (unless --keep-device).
 */
export function stepsPlayer(steps, actions = {}) {
    return async (driver) => {
        for (const [k, step] of steps.entries()) {
            for (const [name, act] of Object.entries(actions)) {
                if (step[name] !== undefined) await act(driver, step[name]);
            }
            if (step.key !== undefined) await driver.key(step.key, 'keydown');
            for (let done = 0; done < (step.frames ?? 0); done += 30) {
                await driver.step(Math.min(30, step.frames - done));
                // A moment for the chunk worker to answer, as the world loads round the player.
                await sleep(step.quick ? 5 : 60);
            }
            if (step.key !== undefined) await driver.key(step.key, 'keyup');
            // Played on a frame at a time until the page says so.
            for (let done = 0; step.until !== undefined && !(await driver.eval(step.until)); done++) {
                if (done >= step.most) throw new Error(`${driver.scenario}: never ${step.until} in ${step.most} frames`);
                await driver.step(1);
            }
            if (k === 0) await driver.loseDevice();
            if (step.shot !== undefined) await driver.shot(step.shot);
        }
    };
}

/**
 * Runs drawShots for a game (see the top of this file), with the command line's options (`argv`, `process.argv.slice(2)`
 * unless given). `config`:
 * - `command`: how the game runs it, for the usage line;
 * - `drawGallery`, `painterGallery`: the dev pages' paths, from the base URL (null for none);
 * - `games`: `[name, path]` for each game shot on a fixed frame;
 * - `game`: `{ ready, handle }`, expressions on the page: true once the game is up, and the game (see the top);
 * - `hide`: selectors of the page's own pieces over the game, hidden for each shot;
 * - `ignoreError(error)`: true for a console line that is the browser's, not the game's (the debug view's canvas is
 *   always hidden, and a resource from elsewhere failing to load always ignored);
 * - `scenarios`: `{ name, path, play(driver) }` each, `play` driving the page through `driver` (`eval(expression)`,
 *   `step(frames)`, `key(code, type)`, `loseDevice()`, `shot(name)`, `page`, `scenario`); `stepsPlayer` makes one from steps.
 */
export async function runDrawShots(config, argv = process.argv.slice(2)) {
    const args = argv;
    const option = (name, fallback) => {
        const at = args.indexOf(`--${name}`);
        return at >= 0 ? args[at + 1] : fallback;
    };
    const base = args.find((arg, k) => !arg.startsWith('--') && (k === 0 || !args[k - 1].startsWith('--')));
    const USAGE = `Usage: ${config.command} <base URL of a running vite> --out <folder> [--against <earlier folder>] [--threshold 16] `
        + '[--only gallery|game|painters|scenarios] [--part <part>] [--pose <words>] [--scenario <name>] [--port 9333] [--attach] [--steps 90] [--keep-device] [--keep-going]';
    const ONLY = ['gallery', 'game', 'painters', 'scenarios'];
    const only = option('only', null);
    if (base === undefined || option('out', null) === null || (only !== null && !ONLY.includes(only))) {
        console.error(USAGE);
        process.exit(2);
    }
    const out = option('out', null);
    const against = option('against', null);
    if (against !== null && !existsSync(against)) {
        console.error(`No folder ${against} to compare against`);
        process.exit(2);
    }
    const threshold = Number(option('threshold', '16'));
    const steps = Number(option('steps', '90'));
    const game = config.game.handle;
    const keepGoing = args.includes('--keep-going');
    /** One part of the run: with --keep-going, one that throws is a failure and the run goes on. */
    const part = async (name, play) => {
        if (!keepGoing) return play();
        try {
            await play();
        } catch (error) {
            failures.push(`${name}: ${error.message}`);
            console.log(`${name}: ${error.message.split('\n')[0]}`);
        }
    };

    mkdirSync(out, { recursive: true });
    const chrome = await Chrome.launch({ port: Number(option('port', '9333')), attach: args.includes('--attach') });
    const failures = [];

    /** One page: its screenshot and what went wrong on it. */
    async function shoot(url, play) {
        const page = await chrome.page();
        try {
            try {
                await play(page, url);
            } catch (error) {
                throw new Error(`${url}: ${error.message}\n  ${page.errors.slice(0, 10).join('\n  ')}`);
            }
            const shot = readPng(await page.screenshot());
            // A resource from elsewhere (the analytics' script) failing to load is the network's, not the page's.
            const origin = new URL(base).origin;
            for (const error of page.errors) {
                if (config.ignoreError(error)) continue;
                if (!(error.startsWith('log: Failed to load resource') && !error.includes(origin))) failures.push(`${url}: ${error}`);
            }
            for (const warning of page.warnings) {
                if (/webgpu|wgsl|validation/i.test(warning)) failures.push(`${url}: warning: ${warning}`);
            }
            return { shot, page };
        } finally {
            page.close();
        }
    }

    async function playGallery(page, url) {
        await page.open(url);
        await page.until('window.gallery !== undefined && window.gallery.done', 30000);
        const gallery = await page.eval('JSON.stringify(window.gallery)');
        page.gallery = JSON.parse(gallery);
        for (const message of page.gallery.shaderMessages) failures.push(`${url}: ${message.shader}.wgsl line ${message.line}: ${message.type}: ${message.message}`);
        if (page.gallery.uncapturedErrors > 0) failures.push(`${url}: ${page.gallery.uncapturedErrors} uncaptured GPU errors`);
        // Let the compositor show what was drawn.
        await sleep(300);
    }

    /**
     * Hides what isn't the game's frame for the screenshot: the debug view's own canvas (`client/debug/DebugOverlay.ts`), drawn
     * with Canvas 2D, whose readouts (the hitches, the chunk worker's times) are the real clock's, and the page's own pieces
     * over the game (`config.hide`), which the browser composites a level or so differently from run to run. `SHOW_PAGE` puts
     * the page's pieces back after it.
     */
    const HIDE_PAGE = `for (const each of document.querySelectorAll(${JSON.stringify(['canvas.debug-overlay', ...config.hide].join(', '))})) each.style.visibility = 'hidden'`;
    const SHOW_PAGE = `for (const each of document.querySelectorAll(${JSON.stringify(config.hide.join(', '))})) each.style.visibility = ''`;

    /** Whether the game's runs lose their device part way (--keep-device: not). */
    const losesDevice = !args.includes('--keep-device');

    async function playGame(page, url) {
        await page.open(url, { harness: HARNESS });
        await page.until(config.game.ready, 60000);
        await page.eval('__frames.freeze()');
        // Steps in three goes, with a moment between for the chunk worker to answer, as it may take its time.
        for (let go = 0; go < 3; go++) {
            await page.eval(`__frames.step(${Math.ceil(steps / 3)})`);
            await sleep(700);
            if (go === 0 && losesDevice) {
                // The device lost on purpose, part way: the frame drawn at the end is the one drawn on the new device.
                await page.eval(`${game}.gpu.gpu.device.destroy()`);
                await page.until(`${game}.gpu.gpu.rebuilds === 1`, 10000);
                console.log(`${url}: device lost and made again`);
            }
        }
        await page.eval('__frames.step(1)');
        const { counts, errors } = JSON.parse(await page.eval(`JSON.stringify({ counts: ${game}.gpu.counts, errors: ${game}.gpu.gpu.uncapturedErrors })`));
        page.counts = counts;
        if (errors > 0) failures.push(`${url}: ${errors} uncaptured GPU errors`);
        const messages = await page.eval(`${game}.gpu.shaderMessages.then((all) => JSON.stringify(all))`);
        for (const message of JSON.parse(messages)) failures.push(`${url}: ${message.shader}.wgsl line ${message.line}: ${message.type}: ${message.message}`);
        page.where = await page.eval(`JSON.stringify(${game}.frame.camera)`);
        await page.eval(HIDE_PAGE);
        await sleep(300);
    }

    /** Plays a scenario (see `config.scenarios`): each moment's screenshot into page.shots. */
    async function playScenario(page, url, scenario) {
        await page.open(url, { harness: HARNESS });
        await page.until(config.game.ready, 60000);
        await page.eval('__frames.freeze()');
        page.shots = new Map();
        let lost = false;
        const driver = {
            page,
            scenario: scenario.name,
            eval: (expression) => page.eval(expression),
            step: (frames) => page.eval(`__frames.step(${frames})`),
            key: (code, type) => page.eval(`window.dispatchEvent(new KeyboardEvent(${JSON.stringify(type)}, { code: ${JSON.stringify(code)} }))`),
            /** Loses the GPU's device (once, and not with --keep-device), and waits for the one made in its place. */
            loseDevice: async () => {
                if (lost || !losesDevice) return;
                lost = true;
                await page.eval(`${game}.gpu.gpu.device.destroy()`);
                await page.until(`${game}.gpu.gpu.rebuilds === 1`, 10000);
            },
            shot: async (name) => {
                await page.eval('__frames.step(1)');
                await page.eval(HIDE_PAGE);
                await sleep(300);
                page.shots.set(name, { shot: readPng(await page.screenshot()), where: await page.eval(`JSON.stringify(${game}.frame.camera)`), memory: await page.eval(`JSON.stringify(${game}.hitches.report().memory)`) });
                await page.eval(SHOW_PAGE);
            },
        };
        await scenario.play(driver);
        const errors = await page.eval(`${game}.gpu.gpu.uncapturedErrors`);
        if (errors > 0) failures.push(`${url}: ${errors} uncaptured GPU errors`);
        const messages = await page.eval(`${game}.gpu.shaderMessages.then((all) => JSON.stringify(all))`);
        for (const message of JSON.parse(messages)) failures.push(`${url}: ${message.shader}.wgsl line ${message.line}: ${message.type}: ${message.message}`);
    }

    /** Each screenshot written, by name: its file, and what --against needs of it (the camera, a gallery's cells). */
    const shots = new Map();

    /** Writes a screenshot as <name>.png, and keeps it to compare. */
    function save(name, shot, about = {}) {
        const file = join(out, `${name}.png`);
        writeFileSync(file, writePng(shot));
        shots.set(name, { file, shot, ...about });
    }

    /** The largest difference on any channel between two pixels at the same place. */
    function difference(a, b, i) {
        return Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]));
    }

    /** Whether a pixel is on an edge in a picture: it differs sharply from a neighbour. */
    function onEdge(data, width, height, x, y) {
        const i = (y * width + x) * 4;
        for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
                const nx = x + dx, ny = y + dy;
                if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
                const j = (ny * width + nx) * 4;
                if (Math.max(Math.abs(data[i] - data[j]), Math.abs(data[i + 1] - data[j + 1]), Math.abs(data[i + 2] - data[j + 2])) > EDGE) return true;
            }
        }
        return false;
    }

    /** The numbers for a box of two pictures the same size: how many pixels changed at all, by more than the threshold, the worst, and away from any edge. */
    function numbers(before, now, box) {
        const { width, height } = now;
        let counted = 0, changed = 0, differing = 0, worst = 0, awayFromEdges = 0, worstAway = 0;
        for (let y = box.y; y < Math.min(box.y + box.height, height); y++) {
            for (let x = box.x; x < Math.min(box.x + box.width, width); x++) {
                const i = (y * width + x) * 4;
                counted++;
                const d = difference(before.data, now.data, i);
                if (d === 0) continue;
                changed++;
                if (d <= threshold) continue;
                differing++;
                worst = Math.max(worst, d);
                if (!onEdge(before.data, width, height, x, y) && !onEdge(now.data, width, height, x, y)) {
                    awayFromEdges++;
                    worstAway = Math.max(worstAway, d);
                }
            }
        }
        return { counted, changed, differing, share: differing / counted, worst, awayFromEdges, worstAway };
    }

    /** The earlier picture, this one and their difference, side by side. */
    function sideBySide(before, now) {
        const { width, height } = now;
        const sheet = { width: width * 3, height, data: Buffer.alloc(width * 3 * height * 4) };
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const i = (y * width + x) * 4, row = y * width * 3;
                before.data.copy(sheet.data, (row + x) * 4, i, i + 4);
                now.data.copy(sheet.data, (row + width + x) * 4, i, i + 4);
                const d = difference(before.data, now.data, i);
                let colour = [0, 0, 0];
                if (d > threshold) colour = onEdge(before.data, width, height, x, y) || onEdge(now.data, width, height, x, y) ? [255, 40, 40] : [255, 230, 0];
                else if (d > 0) colour = [60 + d * 6, 60 + d * 6, 60 + d * 6];
                const at = (row + width * 2 + x) * 4;
                sheet.data[at] = colour[0];
                sheet.data[at + 1] = colour[1];
                sheet.data[at + 2] = colour[2];
                sheet.data[at + 3] = 255;
            }
        }
        return sheet;
    }

    const percent = (share) => `${(share * 100).toFixed(3)}%`;

    /** Holds every screenshot of this run against the one of the same name in `against`, says the numbers, and writes the side-by-sides. */
    function compareAgainst() {
        const earlierAbout = existsSync(join(against, 'shots.json')) ? JSON.parse(readFileSync(join(against, 'shots.json'), 'utf8')) : {};
        mkdirSync(join(out, 'against'), { recursive: true });
        let same = 0;
        const differ = [], missing = [];
        for (const [name, now] of shots) {
            const file = join(against, `${name}.png`);
            if (!existsSync(file)) {
                missing.push(name);
                continue;
            }
            const before = readPng(readFileSync(file));
            if (before.width !== now.shot.width || before.height !== now.shot.height) {
                differ.push(`${name}: ${before.width} by ${before.height} before, ${now.shot.width} by ${now.shot.height} now`);
                continue;
            }
            const whole = numbers(before, now.shot, { x: 0, y: 0, width: now.shot.width, height: now.shot.height });
            const earlier = earlierAbout[name] ?? {};
            const moved = earlier.where !== undefined && now.where !== undefined && earlier.where !== now.where ? `; the camera moved, ${earlier.where} before, ${now.where} now` : '';
            if (whole.changed === 0 && moved === '') {
                same++;
                continue;
            }
            const sheet = join(out, 'against', `${name}.png`);
            writeFileSync(sheet, writePng(sideBySide(before, now.shot)));
            differ.push(`${name}: ${whole.changed} pixels changed, ${percent(whole.share)} by more than ${threshold} (worst ${whole.worst}); away from any edge ${whole.awayFromEdges} (worst ${whole.worstAway})${moved}: ${sheet}`);
            // The painter gallery pose by pose: only those that changed.
            for (const cell of now.cells ?? []) {
                const inCell = numbers(before, now.shot, cell);
                if (inCell.changed === 0) continue;
                differ.push(`    ${cell.part} / ${cell.name}: ${inCell.changed} changed, ${percent(inCell.share)} by more than ${threshold} (worst ${inCell.worst}), away from any edge ${inCell.awayFromEdges}`);
            }
            const earlierPoses = JSON.stringify((earlier.cells ?? []).map((cell) => cell.name));
            if (now.cells !== undefined && earlier.cells !== undefined && earlierPoses !== JSON.stringify(now.cells.map((cell) => cell.name))) {
                differ.push(`    (its poses are not the ones it had before, so its cells may not line up)`);
            }
        }
        console.log(`\nagainst ${against}: ${same} of ${shots.size} the same to the pixel`);
        for (const line of differ) console.log(`  ${line}`);
        if (missing.length > 0) console.log(`  new, with nothing to compare: ${missing.join(', ')}`);
    }

    try {
        if ((only === null || only === 'gallery') && config.drawGallery !== null) await part('gallery', async () => {
            const gallery = await shoot(`${base}${config.drawGallery}`, playGallery);
            save('gallery', gallery.shot);
            // The canvas copied to the GPU and painted blue straight after: still red if the copy took it as it was.
            const [sx, sy] = gallery.page.gallery.snapshot;
            const i = (sy * gallery.shot.width + sx) * 4;
            const kept = gallery.shot.data[i] > 200 && gallery.shot.data[i + 2] < 50;
            console.log(`snapshot: a canvas painted over straight after copyExternalImageToTexture returned is drawn ${kept ? 'as it was (red): the copy took it at the call' : `as painted after (${[...gallery.shot.data.subarray(i, i + 3)]}): the copy did NOT take it at the call`}`);
            if (!kept) failures.push('the canvas copied to the GPU was read after it was painted over');
            console.log(`gallery: ${JSON.stringify(gallery.page.gallery.counts)}`);
        });
        if (only === null || only === 'game') {
            for (const [name, path] of config.games) {
                await part(name, async () => {
                    const shot = await shoot(`${base}${path}`, playGame);
                    save(name, shot.shot, { where: shot.page.where });
                    console.log(`${name}: ${JSON.stringify(shot.page.counts)}`);
                });
            }
        }
        if ((only === null || only === 'painters') && config.painterGallery !== null) {
            const gallery = `${base}${config.painterGallery}`;
            let parts = option('part', null) === null ? null : [option('part', null)];
            if (parts === null) parts = (await shoot(gallery, playGallery)).page.gallery.parts;
            const pose = option('pose', null);
            const onlyPose = pose === null ? '' : `&pose=${encodeURIComponent(pose)}`;
            for (const each of parts) {
                await part(`painters-${each}`, async () => {
                    const painted = await shoot(`${gallery}?part=${each}${onlyPose}`, playGallery);
                    save(`painters-${each}${pose === null ? '' : `-${pose.replace(/[^a-z0-9]+/gi, '-')}`}`, painted.shot, { cells: painted.page.gallery.cells });
                    console.log(`painters-${each}: ${painted.page.gallery.cells.length} poses, ${JSON.stringify(painted.page.gallery.counts)}`);
                });
            }
        }
        if (only === null || only === 'scenarios') {
            const named = option('scenario', null);
            const scenarios = config.scenarios.filter((each) => named === null || each.name === named);
            if (scenarios.length === 0) failures.push(`No scenario ${named}: there are ${config.scenarios.map((each) => each.name).join(', ')}`);
            for (const scenario of scenarios) {
                await part(scenario.name, async () => {
                    const played = await shoot(`${base}${scenario.path}`, (page, url) => playScenario(page, url, scenario));
                    for (const [name, moment] of played.page.shots) {
                        save(name, moment.shot, { where: moment.where });
                        console.log(`${name} memory: ${moment.memory}`);
                    }
                });
            }
        }
    } finally {
        chrome.close();
    }

    const about = Object.fromEntries([...shots].map(([name, shot]) => [name, { where: shot.where, cells: shot.cells }]));
    writeFileSync(join(out, 'shots.json'), `${JSON.stringify(about, null, 1)}\n`);
    console.log(`${shots.size} screenshot(s) in ${out}`);
    if (against !== null) compareAgainst();
    if (failures.length > 0) {
        console.log(`\nFAILED: ${failures.length} problem(s)`);
        for (const failure of failures.slice(0, 40)) console.log(`  ${failure}`);
        process.exit(1);
    }
    console.log('no errors');
}
