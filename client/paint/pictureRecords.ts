import type { Texture } from '../render/Texture';
import type { PictureRequest, PictureSource } from './PictureRequest';
import { currentRequest } from './requestContext';

/**
 * What each picture is: its key and the request that made it (see `PictureRequest`), recorded the first time the key is
 * made (by `sprite()`, or by art that makes its texture itself: a door's frames, the monster's parts, a ruined copy).
 * A picture made while no request was being answered has a key and no request.
 *
 * Pictures that aren't made through a request at all, and are a later stage's to bring in, are marked with what they are
 * (`markUnlisted`), from the table of them, `UNLISTED_PICTURES`.
 */

const byKey = new Map<string, Texture>();
const keys = new WeakMap<Texture, string>();
const requests = new WeakMap<Texture, PictureRequest | null>();

/** The keys recorded while a request runs (`runRequest`), or null while none is collecting. */
let collected : string[] | null = null;
/**
 * The keys the request running now has reached, made now or before (`answerRequest`), or null while none runs. A request
 * run inside it (a source turned back with `pictureFor`) reaches its own: they are not added here.
 */
let reached : string[] | null = null;
/**
 * The keys reached while the picture being painted now is painted (one sprite's painting may draw another sprite), or
 * null while none is: kept with the picture (`madeWith`), so handing it back again counts them too.
 */
let inside : string[] | null = null;
/** The keys each picture reached as it was painted, for the few whose painting draws another picture. */
const madeWith = new WeakMap<Texture, readonly string[]>();
/**
 * Pictures made while no request was being answered (an image for the page's HTML made by calling the art directly), and
 * how many: each takes the request of the first request that hands it back again (`noteUsed`), so it can be asked for.
 */
const orphans = new WeakSet<Texture>();
let orphanCount = 0;

/** Records that `texture` is the picture `key` names, made by `request` (the one being answered now, unless said). */
export function recordPicture(key : string, texture : Texture, request : PictureRequest | null = currentRequest()) {
    byKey.set(key, texture);
    keys.set(texture, key);
    texture.key = key;
    requests.set(texture, request);
    if (request === null) {
        orphans.add(texture);
        orphanCount++;
    }
    if (collected !== null) collected.push(key);
    if (reached !== null) reached.push(key);
    if (inside !== null) inside.push(key);
}

/**
 * Says a picture made before was handed back again: art that keeps its own pictures (or `sprite()`'s cache) calls this
 * as it hands one back, so the request running now counts it among its pictures (`answerRequest`), whatever painted it
 * first, and the pictures its painting drew too. Runs on every cache hit, in frames too: outside a request run and a
 * picture's painting it is two comparisons.
 */
export function noteUsed(texture : Texture) {
    if (orphanCount > 0 && orphans.has(texture)) adopt(texture);
    if (reached === null && inside === null) return;
    const key = keys.get(texture);
    if (key === undefined) return;
    const drew = madeWith.get(texture);
    if (reached !== null) {
        reached.push(key);
        if (drew !== undefined) reached.push(...drew);
    }
    if (inside !== null) {
        inside.push(key);
        if (drew !== undefined) inside.push(...drew);
    }
}

/** An orphan handed back while a request is answered: that request makes it too, so it's its request from now on. */
function adopt(texture : Texture) {
    const request = currentRequest();
    if (request === null) return;
    requests.set(texture, request);
    orphans.delete(texture);
    orphanCount--;
}

/** Starts noting the pictures a picture's painting reaches (`sprite()`, round its painting); hands back what was noting before, for `stopPainting`. */
export function startPainting() : string[] | null {
    const outer = inside;
    inside = [];
    return outer;
}

/** Stops noting: the keys reached since `startPainting`, which also count for the picture being painted round it. */
export function stopPainting(outer : string[] | null) : string[] {
    const drew = inside ?? [];
    inside = outer;
    if (outer !== null) outer.push(...drew);
    return drew;
}

/**
 * Paints a picture's pixels with `paint`, noting the pictures its painting draws (an icon in words, a face in a badge) and
 * keeping them with it, so handing it back again reaches them too, as the first time did.
 */
export function paintRecorded<T>(texture : Texture, paint : () => T) : T {
    const outer = startPainting();
    let drew : string[] = [];
    let painted : T;
    try {
        painted = paint();
    } finally {
        drew = stopPainting(outer);
    }
    recordMadeWith(texture, drew);
    return painted;
}

/** Keeps the keys a picture's painting reached (`stopPainting`) with it, so handing it back again reaches them too. */
export function recordMadeWith(texture : Texture, drew : readonly string[]) {
    if (drew.length > 0) madeWith.set(texture, [...new Set(drew)]);
}

/**
 * Starts a request run inside whatever is being painted (a source turned back with `pictureFor`): what it reaches is
 * its own, not the picture's. Hands back what was noting before, for `leaveOwnRun`.
 */
export function enterOwnRun() : string[] | null {
    const outer = inside;
    inside = null;
    return outer;
}

/** Ends what `enterOwnRun` began. */
export function leaveOwnRun(outer : string[] | null) {
    inside = outer;
}

/** Forgets the picture recorded under a key, if it's this texture: a picture that comes and goes (words), dropped from its cache. */
export function forgetPicture(key : string, texture : Texture) {
    if (byKey.get(key) === texture) byKey.delete(key);
}

/** The request that made a picture, or null if none was being answered (or it wasn't recorded). */
export function requestOf(texture : Texture) : PictureRequest | null {
    return requests.get(texture) ?? null;
}

/** A picture's key, or null if it wasn't recorded. */
export function keyOf(texture : Texture) : string | null {
    return keys.get(texture) ?? null;
}

/** The picture recorded under a key, or null if none has been made. */
export function pictureByKey(key : string) : Texture | null {
    return byKey.get(key) ?? null;
}

/** The request that made the picture a key names, or null. */
export function requestOfKey(key : string) : PictureRequest | null {
    const texture = byKey.get(key);
    return texture === undefined ? null : requestOf(texture);
}

/** The key of every picture recorded so far, in the order first made. */
export function recordedKeys() : string[] {
    return [...byKey.keys()];
}

/** A picture as plain data, for art that is handed one: its key and its request. Throws for a picture with no request. */
export function sourceOf(texture : Texture) : PictureSource {
    const key = keys.get(texture), request = requests.get(texture);
    if (key === undefined || request === undefined || request === null) throw new Error(`A picture handed to art must have a request (key ${key ?? 'none'})`);
    return { key, request };
}

/** Starts collecting the keys recorded from now (for `runRequest`); hands back what was collecting before, for `stopCollecting`. */
export function startCollecting() : string[] | null {
    const outer = collected;
    collected = [];
    return outer;
}

/** Stops collecting: the keys recorded since `startCollecting`, which also count for whatever was collecting before it. */
export function stopCollecting(outer : string[] | null) : string[] {
    const made = collected ?? [];
    collected = outer;
    if (outer !== null) outer.push(...made);
    return made;
}

/** Starts noting the keys a request reaches (for `answerRequest`); hands back what was noting before, for `stopReaching`. */
export function startReaching() : string[] | null {
    const outer = reached;
    reached = [];
    return outer;
}

/** Stops noting: the keys reached since `startReaching`, each once, in the order first reached. They don't count for what was noting before. */
export function stopReaching(outer : string[] | null) : string[] {
    const keysReached = reached ?? [];
    reached = outer;
    return [...new Set(keysReached)];
}

/**
 * Pictures that aren't paintings, so have no request: what each kind is. Every painting has a request and is painted by
 * the paint worker (a floor too, as piecework from its chunk's look, handed over as a held picture).
 */
export enum Unlisted {
    /** The live cake monster's whole picture, never painted: the draw list stands the rig by its parts. */
    POSED,
    /** A picture of numbers written on the CPU (`DataPicture`). */
    DATA_PICTURES,
    /** A picture drawn within the frame (`DrawTarget`). */
    DRAW_TARGETS,
}

/** A kind of picture left out of requests, and why. */
export interface UnlistedPicture {
    readonly kind : Unlisted;
    readonly why : string;
}

/** Every kind of picture that isn't a painting, and why. Only `Texture`s are marked; the rest are known by their class. */
export const UNLISTED_PICTURES : readonly UnlistedPicture[] = [
    { kind: Unlisted.POSED, why: "The live cake monster rig's whole-monster picture is never painted; the draw list stands the rig by its parts, which have requests." },
    { kind: Unlisted.DATA_PICTURES, why: 'A data picture is numbers written on the CPU each frame, not a painting: nothing to ask a worker for.' },
    { kind: Unlisted.DRAW_TARGETS, why: 'A draw target is drawn by the GPU within the frame, from the list itself.' },
];

const unlisted = new WeakMap<Texture, Unlisted>();

/** Marks a texture made outside any request as one of the kinds left out for now (`UNLISTED_PICTURES`). */
export function markUnlisted(texture : Texture, kind : Unlisted) {
    unlisted.set(texture, kind);
}

/** What kind of left-out picture a texture is, or null if it isn't marked. */
export function unlistedOf(texture : Texture) : Unlisted | null {
    return unlisted.get(texture) ?? null;
}
