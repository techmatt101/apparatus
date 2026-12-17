import type { Texture } from '../render/Texture';
import type { PictureGate } from '../render/PictureGate';
import { type SpriteBase, spriteBase } from '../render/spriteBase';
import type { HeldSource } from '../render/draw/HeldPicture';
import { letPictureGo } from '../chunks/FloorSource';
import type { SheetPicture } from '../render/SheetPicture';
import type { PaintAnswer, Painter } from './Painter';
import { type PictureRequest, requestText } from './PictureRequest';
import { pictureByKey, requestOf } from './pictureRecords';

/** Gives a texture whose size came with its picture that size, its lift and its art's measures. */
function sizeFrom(texture : Texture, picture : SheetPicture) {
    texture.width = picture.width;
    texture.height = picture.height;
    texture.liftY = picture.liftY;
    texture.measures = picture.measures;
    texture.isSized = true;
}

/**
 * The page's side of every sprite's picture. The page only describes a sprite (its key, size, lift and request); the
 * paint worker paints it. Asked whether a described texture is ready (`isReady`, by the renderer and the GPU's
 * executor as they draw), the supply answers from the pictures that have come, and for one that hasn't come asks the
 * painter for its request, once: a request in flight isn't asked again. A sprite reference's request is widened first
 * (`widen`: its group's, so every face or state of it comes together). The answer is one sheet with every picture
 * the request reaches; each is copied to the GPU in one copy (`DrawExecutor.takeSheet`), its key is ready from then on
 * (a key the page hasn't described yet is ready the moment it does), and where it stands is kept for its shadow. The
 * sheet is let go once the copies are done.
 *
 * What isn't ready isn't drawn. A picture the GPU loses (its atlas page emptied, the device lost) is told back
 * (`lost`) and asked for again when next drawn. A new resolution (`setResolution`) makes everything not ready, cancels
 * what's in flight, and asks afresh as things are drawn. A request that fails is asked once more; failing twice it's
 * given up, warned of once, and its pictures are never drawn.
 */

/** Priorities, lower sooner: pictures wanted on screen now, then pictures asked for ahead of need (the next chunks' furniture). */
export const DRAWN_PRIORITY = 0;
export const AHEAD_PRIORITY = 2;
/** A request is asked for at most this many times. */
const MOST_TRIES = 2;

/** What the supply has done, all told, for the hitch readout (which keeps one from level to level). */
export class PictureCounts {
    /** Requests asked for, answered, and failed. */
    asked = 0;
    arrived = 0;
    failed = 0;
    /** Pictures that came on those sheets, and pictures the GPU lost since (asked for again when next drawn). */
    pictures = 0;
    lost = 0;
    /** Of those answered, how many were read from the paint worker's store rather than painted, and how long reading took (ms): all told, and the worst. */
    stored = 0;
    readMs = 0;
    readMsWorst = 0;
    /** How long painting took in the worker (those painted), and from asking to coming (all of them) (ms): all told, and the worst. */
    paintMs = 0;
    paintMsWorst = 0;
    roundTripMs = 0;
    roundTripMsWorst = 0;
    /** Pictures left out of the last frame as not ready, all told, the frames that left any out, and the longest run of such frames (ms). */
    skippedNow = 0;
    skipped = 0;
    framesSkipping = 0;
    longestSkipMs = 0;
    /** The run of frames leaving pictures out going on now (ms). */
    skipRunMs = 0;

    /** A request came, painted in `ms` (or read from the store in it, `isStored`). */
    came(ms : number, roundTripMs : number, pictures : number, isStored : boolean) {
        this.arrived++;
        this.pictures += pictures;
        if (isStored) {
            this.stored++;
            this.readMs += ms;
            this.readMsWorst = Math.max(this.readMsWorst, ms);
        } else {
            this.paintMs += ms;
            this.paintMsWorst = Math.max(this.paintMsWorst, ms);
        }
        this.roundTripMs += roundTripMs;
        this.roundTripMsWorst = Math.max(this.roundTripMsWorst, roundTripMs);
    }

    /** A frame was drawn `ms` after the one before, leaving `skipped` pictures out. */
    drawn(skipped : number, ms : number) {
        this.skippedNow = skipped;
        if (skipped === 0) {
            this.skipRunMs = 0;
            return;
        }
        this.skipped += skipped;
        this.framesSkipping++;
        this.skipRunMs += ms;
        this.longestSkipMs = Math.max(this.longestSkipMs, this.skipRunMs);
    }

    reset() {
        this.asked = this.arrived = this.failed = this.pictures = this.lost = 0;
        this.stored = this.readMs = this.readMsWorst = 0;
        this.paintMs = this.paintMsWorst = this.roundTripMs = this.roundTripMsWorst = 0;
        this.skippedNow = this.skipped = this.framesSkipping = this.longestSkipMs = this.skipRunMs = 0;
    }
}

/** What takes a painted sheet's pictures (the GPU's executor). */
export interface SheetTaker {
    takeSheet(sheet : HeldSource, pictures : readonly SheetPicture[], done : () => void, planes : HeldSource | null) : void;
}

/** A request in flight: who was asked, its id there, and the keys of the pictures it was asked for. */
class InFlight {
    id = -1;
    readonly wanting : string[] = [];

    constructor(readonly painter : Painter) {}
}

/** What a supply hands its sheets to and hears losses from: the GPU's executor, or a test's. */
export interface PictureTaker extends SheetTaker {
    onPicturesLost : ((keys : readonly string[]) => void) | null;
}

export interface PictureSupplyOptions {
    /** The request to ask for in place of a picture's own (a sprite reference's group's); as it is if not given. */
    readonly widen? : (request : PictureRequest) => PictureRequest;
    readonly counts? : PictureCounts;
    readonly now? : () => number;
}

export class PictureSupply implements PictureGate {
    readonly #painter : () => Painter;
    readonly #taker : SheetTaker;
    readonly #widen : (request : PictureRequest) => PictureRequest;
    readonly #now : () => number;
    readonly counts : PictureCounts;
    /** Every picture come and still on the GPU, by key: its size, where it stands and its art's measures. */
    readonly #came = new Map<string, SheetPicture>();
    /** Requests in flight, by their text. */
    readonly #inFlight = new Map<string, InFlight>();
    /** How many times each request has failed, by its text. */
    readonly #failures = new Map<string, number>();
    /** Keys of textures with no request to ask for, or whose request didn't bring them: warned of once each, never asked for again. */
    readonly #unaskable = new Set<string>();
    /** Moves on with each new resolution: an answer to an ask from before is dropped. */
    #generation = 0;
    /** Those waiting for every one of some pictures (`whenReady`), looked at again as each answer comes. */
    readonly #waiters : PicturesWaiter[] = [];

    /** `painter` gives whoever paints now (the paint worker, made again if it stopped); `taker` copies sheets to the GPU. */
    constructor(painter : () => Painter, taker : SheetTaker, options : PictureSupplyOptions = {}) {
        this.#painter = painter;
        this.#taker = taker;
        this.#widen = options.widen ?? ((request) => request);
        this.#now = options.now ?? (() => performance.now());
        this.counts = options.counts ?? new PictureCounts();
    }

    /** Requests asked for and not yet answered. */
    get waiting() : number {
        return this.#inFlight.size;
    }

    /** Pictures come and held. */
    get held() : number {
        return this.#came.size;
    }

    isReady(texture : Texture) : boolean {
        if (!texture.isDescribed) return true;
        const key = texture.key;
        if (key === null) return false;
        let came = this.#came.get(key);
        if (came === undefined) {
            this.#want(texture, key);
            // A painter in this thread answers at once.
            came = this.#came.get(key);
            if (came === undefined) return false;
        }
        if (!texture.isSized) sizeFrom(texture, came);
        return true;
    }

    baseOf(texture : Texture) : SpriteBase | null {
        const stands = texture.standsLike ?? texture;
        if (!stands.isDescribed) return spriteBase(stands);
        const key = stands.key;
        return key === null ? null : this.#came.get(key)?.base ?? null;
    }

    /**
     * Resolves once every one of `textures` is ready, each asked for as if drawn (at once if they all are already). A
     * picture that can't come (no request, or one that failed every try, both warned of) is waited for no longer.
     */
    whenReady(textures : readonly Texture[]) : Promise<void> {
        const waiter = new PicturesWaiter(textures);
        if (this.#isSettled(waiter)) return Promise.resolve();
        this.#waiters.push(waiter);
        return waiter.settled;
    }

    /** Whether everything a waiter waits for is ready or can't come. */
    #isSettled(waiter : PicturesWaiter) : boolean {
        const textures = waiter.textures;
        let isSettled = true;
        for (let i = 0; i < textures.length; i++) {
            const texture = textures[i];
            if (this.isReady(texture)) continue;
            const key = texture.key;
            if (key === null || this.#unaskable.has(key)) continue;
            const request = requestOf(texture);
            if (request !== null && (this.#failures.get(requestText(this.#widen(request))) ?? 0) >= MOST_TRIES) continue;
            isSettled = false;
        }
        return isSettled;
    }

    /** Asks for a request ahead of need (the furniture of chunks coming up), widened as a picture's own would be. */
    ask(request : PictureRequest, priority = AHEAD_PRIORITY) {
        this.#ask(this.#widen(request), priority);
    }

    /** The GPU no longer has these pictures: not ready, to be asked for again when next drawn. */
    lost(keys : readonly string[]) {
        for (let i = 0; i < keys.length; i++) {
            if (this.#came.delete(keys[i])) this.counts.lost++;
        }
    }

    /** Everything is painted again at a new resolution: the painter told, nothing ready, nothing in flight. */
    setResolution(resolution : number) {
        this.#painter().setResolution(resolution);
        this.forget();
    }

    /** Nothing ready and nothing in flight: what's drawn is asked for afresh. */
    forget() {
        this.#generation++;
        for (const flight of this.#inFlight.values()) flight.painter.cancel(flight.id);
        this.#inFlight.clear();
        this.#came.clear();
        this.#failures.clear();
        // Whoever waits has what they wait for asked for afresh.
        this.#settleWaiters();
    }

    #want(texture : Texture, key : string) {
        if (this.#unaskable.has(key)) return;
        const request = requestOf(texture);
        if (request === null) {
            this.#unaskable.add(key);
            console.warn(`The picture '${key}' has no request, so it can't be asked for and isn't drawn`);
            return;
        }
        this.#ask(this.#widen(request), DRAWN_PRIORITY, key);
    }

    #ask(request : PictureRequest, priority : number, wanting : string | null = null) {
        const text = requestText(request);
        const asked = this.#inFlight.get(text);
        if (asked !== undefined) {
            if (wanting !== null && !asked.wanting.includes(wanting)) asked.wanting.push(wanting);
            return;
        }
        if ((this.#failures.get(text) ?? 0) >= MOST_TRIES) return;
        const painter = this.#painter();
        const flight = new InFlight(painter);
        if (wanting !== null) flight.wanting.push(wanting);
        this.#inFlight.set(text, flight);
        this.counts.asked++;
        const generation = this.#generation, askedAt = this.#now();
        const id = painter.ask(request, priority, (answer) => this.#answered(text, generation, askedAt, answer));
        flight.id = id;
    }

    #answered(text : string, generation : number, askedAt : number, answer : PaintAnswer) {
        const sheet = answer.sheet, planes = answer.planes as HeldSource | null;
        if (generation !== this.#generation) {
            if (sheet !== null) letPictureGo(sheet as HeldSource);
            if (planes !== null) letPictureGo(planes);
            return;
        }
        const flight = this.#inFlight.get(text);
        this.#inFlight.delete(text);
        if (sheet === null) {
            this.counts.failed++;
            const failures = (this.#failures.get(text) ?? 0) + 1;
            this.#failures.set(text, failures);
            if (failures >= MOST_TRIES) console.warn(`A picture request failed ${failures} times, so its pictures aren't drawn: ${text}: ${answer.error}`);
            this.#settleWaiters();
            return;
        }
        const pictures = answer.pictures;
        this.#taker.takeSheet(sheet as HeldSource, pictures, () => {
            letPictureGo(sheet as HeldSource);
            if (planes !== null) letPictureGo(planes);
        }, planes);
        for (let i = 0; i < pictures.length; i++) {
            const picture = pictures[i];
            this.#came.set(picture.key, picture);
            // A picture whose size came with it (words, glyphs) is laid out from the next frame.
            const described = pictureByKey(picture.key);
            if (described !== null && !described.isSized) sizeFrom(described, picture);
        }
        this.counts.came(answer.ms, this.#now() - askedAt, pictures.length, answer.isStored);
        // A picture its request didn't bring would be asked for every frame: it's given up, and said.
        const wanting = flight === undefined ? [] : flight.wanting;
        for (let i = 0; i < wanting.length; i++) {
            if (this.#came.has(wanting[i]) || this.#unaskable.has(wanting[i])) continue;
            this.#unaskable.add(wanting[i]);
            console.warn(`The picture '${wanting[i]}' didn't come with its request (${text}), so it isn't drawn`);
        }
        this.#settleWaiters();
    }

    /** Lets go of every waiter whose pictures have all come (or can't). */
    #settleWaiters() {
        const waiters = this.#waiters;
        for (let i = waiters.length - 1; i >= 0; i--) {
            if (!this.#isSettled(waiters[i])) continue;
            const waiter = waiters[i];
            waiters.splice(i, 1);
            waiter.settle();
        }
    }
}

/** Some pictures waited for together, and the promise that resolves once they've all come. */
class PicturesWaiter {
    readonly settled : Promise<void>;
    settle : () => void = () => {};

    constructor(readonly textures : readonly Texture[]) {
        this.settled = new Promise((resolve) => {
            this.settle = resolve;
        });
    }
}
