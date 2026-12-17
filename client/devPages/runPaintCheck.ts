/*
 * The paint check (a dev page, and the paintCheck tool): every picture a game's art can make, asked of its paint worker
 * and painted on the page, timed and compared.
 *
 * The requests are the game's (every picture its art can make). First the timing pass: each asked of the worker, one at
 * a time (so a round trip is painting and moving the sheet, not waiting in a queue), while the page notes the gaps
 * between its own animation frames. Then the compare pass: each asked of the worker again (now painted before, so this
 * also checks a repeat ask gives the whole answer) and painted on the page by a `LocalPainter`, and every picture
 * compared, its records and its pixels byte for byte. Both are the CPU painting the same calls on an `OffscreenCanvas`,
 * so they match exactly; the few that can't are excused by the game, each with its reason. The results go on
 * `window.paintCheck` (`{ done, results }`) and on the page.
 *
 * Then the floors, if the game has them: chunks of a real world, each floor asked of the worker as piecework and painted
 * on the page by a `LocalPainter`, timed and compared pixel for pixel. Last, how long a sprite's request waits while
 * eight floors paint in the worker, next to how long it takes alone.
 */
import { LocalPainter } from '../paint/LocalPainter';
import type { PaintAnswer, PiecesAnswer } from '../paint/Painter';
import type { PieceworkAsk, SheetImage } from '../paint/paintMessages';
import type { SheetPicture } from '../render/SheetPicture';
import { type PictureRequest, requestText } from '../paint/PictureRequest';
import { WorkerPainter } from '../paint/WorkerPainter';
import { context2d, createCanvas, paintOffscreen } from '../render/canvas2d';
import { chunkResolution, setArtResolution, spriteResolution } from '../render/resolution';
import { repaintSprites } from '../render/spriteCache';

/** A kind of picture (an art name) the worker can't paint the same as the page yet, and why. */
export interface Excuse {
    readonly art : string;
    readonly why : string;
}

/** A game's floors for the check: chunks' looks from a real world, how a floor is asked for, and the points of a line it never sent. */
export interface PaintCheckFloors<L> {
    /** Chunks' looks to paint, each named for the results. */
    looks() : Promise<Array<{ name : string; look : L }>>;
    /** How to ask a painter for a floor: one asker for each painter (an asker may keep what it has sent that painter). */
    asker() : (look : L) => PieceworkAsk;
    /** How many points of a line were painted without being sent, so far. */
    linePointsMissed() : number;
}

/** What a game hands the paint check. */
export interface PaintCheckOptions<L> {
    /** Where the page says how it goes. */
    readonly report : HTMLElement;
    /** Every face the page's fonts have, as `document.fonts.load` names one: loaded before anything is painted. */
    readonly fonts : readonly string[];
    /** The page's font stylesheet, for the worker to load the same fonts from; null for none. */
    fontSheet() : string | null;
    /** Every picture to check (asked once the fonts are in). */
    requests() : readonly PictureRequest[];
    /** A new paint worker (the game's own entry, which Vite builds from the page). */
    worker() : Worker;
    /** A first request, so a worker that fails to start shows as a failed answer instead of a wait forever. */
    readonly probe : PictureRequest;
    /** The pictures excused from matching, each with why. */
    readonly excused : readonly Excuse[];
    /** Whether a request is for a sprite (timed while floors paint). */
    isSprite(request : PictureRequest) : boolean;
    /** The floors to check; null for a game with none. */
    readonly floors : PaintCheckFloors<L> | null;
}

/** How long the page waits for the web fonts before painting without them (ms). */
const FONT_WAIT_MS = 5000;
/** A frame gap this many times the median counts as a long one. */
const LONG_GAP = 1.5;
/** How many mismatches are listed in full. */
const LISTED_MISMATCHES = 20;

/** The middle, the 95th percentile and the worst of some times (ms). */
interface Spread {
    median : number;
    p95 : number;
    worst : number;
}

/** How many floors are asked for at once while a sprite's requests wait, and how many sprite requests are timed. */
const FLOORS_AT_ONCE = 8;
const SPRITES_TIMED = 12;

/** What the floors pass found. */
export interface FloorResults {
    /** The chunks painted, as zone and place. */
    chunks : string[];
    /** Each floor's painting in the worker (all its slices), its slices' count and the longest slice, its round trip, and on the page (ms). */
    workerMs : Spread;
    slices : Spread;
    longestSliceMs : number;
    roundTripMs : Spread;
    localMs : Spread;
    matched : number;
    mismatches : string[];
    /** Points of a line the page's painting asked for that were never sent (none should be). */
    linePointsMissed : number;
    /** A sprite request's round trip alone, and while FLOORS_AT_ONCE floors paint (ms). */
    spriteAloneMs : Spread;
    spriteWaitMs : Spread;
}

/** A picture excused from matching, and whether it matched anyway. */
interface ExcusedPicture {
    key : string;
    art : string;
    why : string;
    matched : boolean;
}

export interface PaintCheckResults {
    userAgent : string;
    resolution : number;
    requests : number;
    /** Pictures in all the worker's answers (a picture two requests make counts twice), how many distinct, and the sheets' size. */
    pictures : number;
    distinctPictures : number;
    megabytes : number;
    /** From the worker being made to ready: as the page saw it, and as the worker timed it (ms). */
    startMs : number;
    workerStartMs : number;
    /** Each request's painting in the worker, its round trip as the page saw it, and the timing pass in all (ms). */
    workerMs : Spread;
    worstRequest : string;
    roundTripMs : Spread;
    totalMs : number;
    /** The same requests painted on the page, in all (ms). */
    localTotalMs : number;
    /** The page's animation frames through the timing pass: how many, the median gap, how many over 1.5 times it, the worst (ms). */
    frames : { count : number; medianGap : number; longGaps : number; worstGap : number };
    compared : number;
    matched : number;
    excused : ExcusedPicture[];
    mismatched : number;
    mismatches : string[];
    errors : string[];
    floors : FloorResults | null;
    /** The results as a dozen lines, for the page and the runner. */
    summary : string[];
}

interface PaintCheckWindow {
    paintCheck : { done : boolean; results : PaintCheckResults | null; error : string | null };
}
const shown = window as unknown as PaintCheckWindow;

let report : HTMLElement | null = null;
const say = (text : string) => {
    if (report !== null) report.textContent = text;
};
/** Paints at a new resolution, as the worker and the game do. */
function setResolution(resolution : number) {
    if (resolution === spriteResolution()) return;
    setArtResolution(resolution, chunkResolution());
    repaintSprites();
}

function spread(times : readonly number[]) : Spread {
    const sorted = [...times].sort((a, b) => a - b);
    const at = (share : number) => (sorted.length === 0 ? 0 : sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))]);
    return { median: at(0.5), p95: at(0.95), worst: sorted.length === 0 ? 0 : sorted[sorted.length - 1] };
}

/** Asks the worker and waits for the answer, with its round trip (ms). */
function askWorker(painter : WorkerPainter, request : PictureRequest) : Promise<{ answer : PaintAnswer; roundTrip : number }> {
    return new Promise((resolve) => {
        const asked = performance.now();
        painter.ask(request, 0, (answer) => resolve({ answer, roundTrip: performance.now() - asked }));
    });
}

/** Lets a sheet go: a worker's picture closed, a canvas emptied (not kept in the pool, whose sizes these would swamp). */
function letGo(sheet : SheetImage | null) {
    if (sheet === null) return;
    if ('close' in sheet) sheet.close();
    else sheet.width = sheet.height = 0;
}

/** The pixels of each picture on a sheet, by key. */
function picturePixels(sheet : SheetImage, width : number, height : number, pictures : readonly SheetPicture[]) : Map<string, Uint8ClampedArray> {
    let canvas : HTMLCanvasElement;
    if ('close' in sheet) {
        canvas = createCanvas(width, height);
        context2d(canvas).drawImage(sheet, 0, 0);
    } else {
        canvas = sheet;
    }
    const ctx = context2d(canvas);
    const pixels = new Map<string, Uint8ClampedArray>();
    for (const picture of pictures) {
        if (picture.pixelWidth <= 0 || picture.pixelHeight <= 0) pixels.set(picture.key, new Uint8ClampedArray(0));
        else pixels.set(picture.key, ctx.getImageData(picture.x, picture.y, picture.pixelWidth, picture.pixelHeight).data);
    }
    if (canvas !== sheet) canvas.width = canvas.height = 0;
    return pixels;
}

/** What differs between two records of one picture (its place on the sheet aside), or null. */
function recordDifference(a : SheetPicture, b : SheetPicture) : string | null {
    const plain = (picture : SheetPicture) => JSON.stringify([picture.width, picture.height, picture.liftY, picture.pixelWidth, picture.pixelHeight, picture.base]);
    return plain(a) === plain(b) ? null : `records ${plain(a)} in the worker, ${plain(b)} on the page`;
}

/** How many pixels differ, and by how much at most in any channel. */
function pixelDifference(a : Uint8ClampedArray, b : Uint8ClampedArray) : string | null {
    if (a.length !== b.length) return `${a.length / 4} pixels in the worker, ${b.length / 4} on the page`;
    let pixels = 0, most = 0;
    for (let i = 0; i < a.length; i += 4) {
        let differs = false;
        for (let c = 0; c < 4; c++) {
            const by = Math.abs(a[i + c] - b[i + c]);
            if (by > 0) differs = true;
            if (by > most) most = by;
        }
        if (differs) pixels++;
    }
    return pixels === 0 ? null : `${pixels} of ${a.length / 4} pixels differ, by up to ${most}`;
}

const round = (ms : number) => Math.round(ms * 10) / 10;

function summarise(results : Omit<PaintCheckResults, 'summary'>) : string[] {
    const excusedMatched = results.excused.filter((picture) => picture.matched).length;
    return [
        `paint check at sprite resolution ${results.resolution}: ${results.requests} requests, ${results.pictures} pictures (${results.distinctPictures} distinct), ${round(results.megabytes)} MB of sheets`,
        `worker start-up: ${round(results.startMs)} ms as the page saw it, ${round(results.workerStartMs)} ms in the worker`,
        `per request in the worker: median ${round(results.workerMs.median)} ms, 95th ${round(results.workerMs.p95)} ms, worst ${round(results.workerMs.worst)} ms (${results.worstRequest})`,
        `round trip: median ${round(results.roundTripMs.median)} ms, 95th ${round(results.roundTripMs.p95)} ms, worst ${round(results.roundTripMs.worst)} ms`,
        `total: ${round(results.totalMs)} ms in the worker pass; the same painted on the page ${round(results.localTotalMs)} ms`,
        `page frames while the worker painted: ${results.frames.count}, median gap ${round(results.frames.medianGap)} ms, ${results.frames.longGaps} over ${LONG_GAP}x it, worst ${round(results.frames.worstGap)} ms`,
        `compared ${results.compared} pictures: ${results.matched} matched, ${results.excused.length} excused (${excusedMatched} of them matched anyway), ${results.mismatched} mismatched`,
        ...results.excused.filter((picture) => !picture.matched).slice(0, 5).map((picture) => `  excused: ${picture.key}: ${picture.why}`),
        ...results.mismatches.slice(0, 5).map((line) => `  mismatch: ${line}`),
        ...floorLines(results.floors),
        ...results.errors.slice(0, 5).map((line) => `  error: ${line}`),
        `${results.mismatched === 0 && results.errors.length === 0 ? 'PASS' : 'FAIL'}: ${results.mismatched} unexcused mismatches, ${results.errors.length} errors`,
    ];
}

function floorLines(floors : FloorResults | null) : string[] {
    if (floors === null) return ['floors: not checked'];
    const span = (times : Spread) => `median ${round(times.median)}, worst ${round(times.worst)}`;
    return [
        `floors: ${floors.chunks.length} chunks (${floors.chunks.join(' ')})`,
        `  in the worker ms ${span(floors.workerMs)}; slices ${span(floors.slices)}, longest slice ${round(floors.longestSliceMs)} ms; round trip ms ${span(floors.roundTripMs)}; on the page ms ${span(floors.localMs)}`,
        `  compared pixel for pixel: ${floors.matched} matched, ${floors.mismatches.length} mismatched; line points not sent: ${floors.linePointsMissed}`,
        `  a sprite request's round trip alone ms ${span(floors.spriteAloneMs)}; while ${FLOORS_AT_ONCE} floors paint ms ${span(floors.spriteWaitMs)}`,
        ...floors.mismatches.slice(0, 5).map((line) => `  floor mismatch: ${line}`),
    ];
}

function askPieces<L>(painter : WorkerPainter | LocalPainter, look : L, ask : (look : L) => PieceworkAsk, priority : number) : Promise<{ answer : PiecesAnswer; roundTrip : number }> {
    return new Promise((resolve) => {
        const asked = performance.now();
        painter.askPieces(ask(look), priority, (answer) => resolve({ answer, roundTrip: performance.now() - asked }));
    });
}

/** A whole picture's pixels. */
function wholePixels(picture : SheetImage, width : number, height : number) : Uint8ClampedArray {
    const all = { key: 'floor', x: 0, y: 0, pixelWidth: width, pixelHeight: height } as SheetPicture;
    return picturePixels(picture, width, height, [all]).get('floor')!;
}

/** The floors pass (see the top of the file). */
async function checkFloors<L>(floors : PaintCheckFloors<L>, worker : WorkerPainter, sprites : readonly PictureRequest[], errors : string[]) : Promise<FloorResults> {
    say('Building a world for its floors…');
    const looks = await floors.looks();
    const local = new LocalPainter(setResolution);
    const workerWirer = floors.asker(), localWirer = floors.asker();
    const workerMs : number[] = [], slices : number[] = [], roundTrips : number[] = [], localMs : number[] = [];
    let longestSliceMs = 0, matched = 0;
    const mismatches : string[] = [];
    const missedBefore = floors.linePointsMissed();
    for (const { name, look } of looks) {
        say(`Floors: ${name}…`);
        const { answer, roundTrip } = await askPieces(worker, look, workerWirer, 1);
        const { answer: here } = await askPieces(local, look, localWirer, 1);
        if (answer.error !== null || here.error !== null) {
            errors.push(`floor ${name}: ${answer.error ?? here.error}`);
            letGo(answer.picture);
            letGo(here.picture);
            continue;
        }
        workerMs.push(answer.ms);
        slices.push(answer.slices);
        longestSliceMs = Math.max(longestSliceMs, answer.longestSliceMs);
        roundTrips.push(roundTrip);
        localMs.push(here.ms);
        const difference = pixelDifference(wholePixels(answer.picture!, answer.width, answer.height), wholePixels(here.picture!, here.width, here.height));
        if (difference === null) matched++;
        else mismatches.push(`${name}: ${difference}`);
        letGo(answer.picture);
        letGo(here.picture);
    }

    // A sprite's wait: alone, then asked just after FLOORS_AT_ONCE floors, sooner than them.
    say('Timing a sprite request while floors paint…');
    const timed = sprites.slice(0, SPRITES_TIMED);
    const alone : number[] = [];
    for (const request of timed) {
        const { answer, roundTrip } = await askWorker(worker, request);
        alone.push(roundTrip);
        letGo(answer.sheet);
    }
    const waits : number[] = [];
    for (const request of timed) {
        const floors = looks.slice(0, FLOORS_AT_ONCE).map(({ look }) => askPieces(worker, look, workerWirer, 1));
        const { answer, roundTrip } = await askWorker(worker, request);
        waits.push(roundTrip);
        letGo(answer.sheet);
        for (const floor of await Promise.all(floors)) letGo(floor.answer.picture);
    }
    return {
        chunks: looks.map(({ name }) => name), workerMs: spread(workerMs), slices: spread(slices), longestSliceMs, roundTripMs: spread(roundTrips),
        localMs: spread(localMs), matched, mismatches, linePointsMissed: floors.linePointsMissed() - missedBefore,
        spriteAloneMs: spread(alone), spriteWaitMs: spread(waits),
    };
}

async function run<L>(options : PaintCheckOptions<L>) : Promise<PaintCheckResults> {
    // The page paints on OffscreenCanvases, as the worker does: a canvas element draws a see-through fill inside a clip
    // a little differently (see `paintOffscreen`), which would hide every real difference among a thousand of those.
    paintOffscreen();
    say('Loading the fonts…');
    await Promise.race([Promise.all(options.fonts.map((font) => document.fonts.load(font))), new Promise((resolve) => setTimeout(resolve, FONT_WAIT_MS))]);
    const fontSheet = options.fontSheet();
    const requests = options.requests();
    const resolution = spriteResolution();
    const errors : string[] = [];

    say(`Starting the paint worker for ${requests.length} requests…`);
    const worker = new WorkerPainter(options.worker(), resolution, fontSheet);
    await new Promise<void>((resolve, reject) => {
        worker.onReady = () => resolve();
        // A first ask, so a worker that fails to start shows up as a failed answer instead of a wait forever.
        worker.ask(options.probe, 0, (answer) => {
            letGo(answer.sheet);
            if (answer.error !== null) reject(new Error(`The paint worker failed: ${answer.error}`));
        });
    });

    // The timing pass: one at a time, the page's frames noted throughout.
    const gaps : number[] = [];
    let lastFrame = -1, isTiming = true;
    const noteFrame = (time : number) => {
        if (lastFrame >= 0) gaps.push(time - lastFrame);
        lastFrame = time;
        if (isTiming) requestAnimationFrame(noteFrame);
    };
    requestAnimationFrame(noteFrame);
    const workerTimes : number[] = [], roundTrips : number[] = [];
    let pictures = 0, bytes = 0, worstMs = -1, worstRequest = '';
    const distinct = new Set<string>();
    const began = performance.now();
    for (let i = 0; i < requests.length; i++) {
        const { answer, roundTrip } = await askWorker(worker, requests[i]);
        if (answer.error !== null) {
            errors.push(`${requestText(requests[i])}: ${answer.error}`);
            continue;
        }
        workerTimes.push(answer.ms);
        roundTrips.push(roundTrip);
        if (answer.ms > worstMs) {
            worstMs = answer.ms;
            worstRequest = requestText(requests[i]);
        }
        pictures += answer.pictures.length;
        for (const picture of answer.pictures) distinct.add(picture.key);
        bytes += answer.width * answer.height * 4;
        letGo(answer.sheet);
        if (i % 50 === 0) say(`Timing: ${i} of ${requests.length} requests painted in the worker…`);
    }
    const totalMs = performance.now() - began;
    isTiming = false;
    const gapSpread = spread(gaps);

    // The compare pass: the worker again, and the page.
    const local = new LocalPainter(setResolution);
    let compared = 0, matched = 0, localTotalMs = 0;
    const excused : ExcusedPicture[] = [], mismatches : string[] = [];
    for (let i = 0; i < requests.length; i++) {
        const request = requests[i];
        const { answer: fromWorker } = await askWorker(worker, request);
        let here : PaintAnswer | null = null;
        const localBegan = performance.now();
        local.ask(request, 0, (answer) => here = answer);
        localTotalMs += performance.now() - localBegan;
        const onPage = here as PaintAnswer | null;
        if (fromWorker.error !== null || onPage === null || onPage.error !== null) {
            if (fromWorker.error === null) errors.push(`${requestText(request)}: on the page, ${onPage?.error ?? 'no answer'}`);
            letGo(fromWorker.sheet);
            letGo(onPage?.sheet ?? null);
            continue;
        }
        const workerKeys = fromWorker.pictures.map((picture) => picture.key), pageKeys = onPage.pictures.map((picture) => picture.key);
        if ([...workerKeys].sort().join('\n') !== [...pageKeys].sort().join('\n')) {
            mismatches.push(`${requestText(request)} gives ${workerKeys.join(', ')} in the worker, ${pageKeys.join(', ')} on the page`);
        }
        const workerPixels = picturePixels(fromWorker.sheet!, fromWorker.width, fromWorker.height, fromWorker.pictures);
        const pagePixels = picturePixels(onPage.sheet!, onPage.width, onPage.height, onPage.pictures);
        const excuse = options.excused.find((entry) => entry.art === request.art) ?? null;
        for (const picture of fromWorker.pictures) {
            const onPagePicture = onPage.pictures.find((other) => other.key === picture.key);
            if (onPagePicture === undefined) continue;
            compared++;
            const difference = recordDifference(picture, onPagePicture) ?? pixelDifference(workerPixels.get(picture.key)!, pagePixels.get(picture.key)!);
            if (excuse !== null) excused.push({ key: picture.key, art: request.art, why: excuse.why, matched: difference === null });
            else if (difference === null) matched++;
            else mismatches.push(`${picture.key} (${requestText(request)}): ${difference}`);
        }
        letGo(fromWorker.sheet);
        letGo(onPage.sheet);
        if (i % 50 === 0) say(`Comparing: ${i} of ${requests.length} requests…`);
    }
    let floors : FloorResults | null = null;
    try {
        // Sprite references, painted already by both passes, so a sprite's wait is waiting, not painting.
        if (options.floors !== null) floors = await checkFloors(options.floors, worker, requests.filter((request) => options.isSprite(request)), errors);
        if (floors !== null) mismatches.push(...floors.mismatches.map((line) => `floor ${line}`));
        if (floors !== null && floors.linePointsMissed > 0) errors.push(`${floors.linePointsMissed} points of a line were painted without being sent`);
    } catch (error) {
        errors.push(`floors: ${error instanceof Error ? error.message : String(error)}`);
    }
    worker.stop();

    const results : Omit<PaintCheckResults, 'summary'> = {
        userAgent: navigator.userAgent, resolution, requests: requests.length, pictures, distinctPictures: distinct.size, megabytes: bytes / (1024 * 1024),
        startMs: worker.startMs ?? 0, workerStartMs: worker.workerStartMs ?? 0,
        workerMs: spread(workerTimes), worstRequest, roundTripMs: spread(roundTrips), totalMs, localTotalMs,
        frames: { count: gaps.length, medianGap: gapSpread.median, longGaps: gaps.filter((gap) => gap > gapSpread.median * LONG_GAP).length, worstGap: gapSpread.worst },
        compared, matched, excused, mismatched: mismatches.length, mismatches: mismatches.slice(0, LISTED_MISMATCHES), errors, floors,
    };
    return { ...results, summary: summarise(results) };
}

/**
 * Runs the check on the page, saying how it goes in `options.report`, and puts the results on `window.paintCheck`
 * (`{ done, results, error }`), which the paintCheck tool reads.
 */
export async function runPaintCheck<L>(options : PaintCheckOptions<L>) : Promise<void> {
    report = options.report;
    shown.paintCheck = { done: false, results: null, error: null };
    await run(options).then((results) => {
        shown.paintCheck = { done: true, results, error: null };
        say(results.summary.join('\n'));
    }, (error : unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        shown.paintCheck = { done: true, results: null, error: message };
        say(`The paint check failed: ${message}`);
    });
}
