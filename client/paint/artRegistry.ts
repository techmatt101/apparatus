import type { Texture } from '../render/Texture';
import { type PictureRequest, type PictureSource, type PlainValue, requestText } from './PictureRequest';
import { enterRequest, leaveRequest, requestAt, requestDepth, withRequest } from './requestContext';
import { type ImageFrame, paintImage } from './imageArt';
import { enterOwnRun, leaveOwnRun, pictureByKey, startCollecting, startReaching, stopCollecting, stopReaching } from './pictureRecords';

/**
 * The art a request can name, by name, and running a request (`runRequest`): what a worker running the same art
 * modules calls to make a request's pictures.
 *
 * Four kinds of art answer requests (an image file's frames, `EngineArt.IMAGE`, the fourth):
 * - a sprite reference (the game's sprite book registers it);
 * - a fixed piece of art (`EngineArt.FIXED`): an `ArtSprite` made while no request is being answered (at a module's top
 *   level) registers itself here by its key, and is found by it;
 * - a named art function with plain arguments (`art(name, fn)`), which registers it and answers its request round each call.
 *
 * An `ArtSprite` made while a request is being answered belongs to that request instead, and is painted when the request
 * is run, so a picture made by a function later (kept in a map) is still found by the function's name and arguments.
 *
 * A request's pictures (`answerRequest`) are every picture its art reaches, made now or before, but not the ones a request
 * run inside it makes (a source turned back with `pictureFor`): those are that request's. So a request gives the same
 * pictures in a fresh copy of the art as in one that has painted much else first, which is what a worker answering many
 * requests needs.
 */

/**
 * The names of the art the engine itself answers, which no game's art may take (`registerArt` refuses them). A game's art
 * names are its own (an enum beside its art), and so are the names its pictures of words and glyph sets are requested
 * under: it hands them to `TextPictures` and to each `GlyphSet` with its request.
 */
export enum EngineArt {
    /** A fixed piece of art, by its key: `{ art: 'fixed', args: [key] }`. */
    FIXED = 'fixed',
    /** Pictures from an image file, a frame table's worth: `{ art: 'image', args: [url, frames, planeUrl?] }` (`imageArt.ts`). */
    IMAGE = 'image',
}

/** Something whose picture is made the first time it's asked for: an `ArtSprite`. */
export interface Paintable {
    readonly key : string;
    texture() : Texture;
}

/** Art as the registry keeps it: anything taking plain values. */
type AnyArt = (...args : never[]) => unknown;

const registry = new Map<string, AnyArt>();
const fixed = new Map<string, Paintable>();
/**
 * The art sprites made while each request was answered, by the request's text: painted each time it's run, so a run that
 * finds them already made (kept in the art's own map) still reaches them.
 */
const builtBy = new Map<string, Paintable[]>();
/** How deep in the requests being answered the innermost run (`runRequest`) began: what's below is another run's. */
let runFloor = 0;

/** Registers art under its name, for `runRequest`. A second piece of art under one name is an error. */
export function registerArt(name : string, make : AnyArt) {
    if (isEngineArt(name)) throw new Error(`The art name '${name}' is the engine's own`);
    if (registry.has(name)) throw new Error(`Two pieces of art are named '${name}'`);
    registry.set(name, make);
}

/**
 * A named art function: registers `make` under `name`, and hands back the function to call in its place, which answers
 * `{ art: name, args }` while `make` runs. Its arguments must be plain values (an optional one may be left out): a picture it's handed is a `PictureSource`
 * (`sourceOf`), turned back into its texture inside (`pictureFor`).
 */
export function art<A extends (PlainValue | undefined)[], R>(name : string, make : (...args : A) => R) : (...args : A) => R {
    registerArt(name, make as AnyArt);
    return (...args : A) : R => {
        // An optional argument left out is left out of the request too: only what was passed is there.
        enterRequest(name, args as readonly PlainValue[]);
        try {
            return make(...args);
        } finally {
            leaveRequest();
        }
    };
}

/** Whether a name is one the engine's own art answers to. */
function isEngineArt(name : string) : boolean {
    return (Object.values(EngineArt) as string[]).includes(name);
}

/**
 * An image file's pictures, one for each frame of `frames` (`[x, y, width, height]` in its pixels), with `planeUrl`'s
 * pixels as their companion planes if it's given (see `imageArt.ts`): made under their request, as art is.
 */
export function imagePictures(url : string, frames : readonly ImageFrame[], planeUrl : string | null = null) : Texture[] {
    const args : PlainValue[] = planeUrl === null ? [url, frames] : [url, frames, planeUrl];
    enterRequest(EngineArt.IMAGE, args);
    try {
        return paintImage(url, frames, planeUrl);
    } finally {
        leaveRequest();
    }
}

/** The request for a fixed piece of art. */
export function fixedRequest(key : string) : PictureRequest {
    return { art: EngineArt.FIXED, args: [key] };
}

/** Registers a fixed piece of art by its key (an `ArtSprite` made at a module's top level). Two with one key is an error. */
export function registerFixed(art : Paintable) {
    if (fixed.has(art.key)) throw new Error(`Two fixed pieces of art have the key '${art.key}'`);
    fixed.set(art.key, art);
}

/** The keys of every fixed piece of art registered so far. */
export function fixedKeys() : string[] {
    return [...fixed.keys()];
}

/**
 * Says an art sprite was made while a request was answered: painted whenever that request, or any it was made inside
 * since the innermost run began, is run.
 */
export function noteBuilt(art : Paintable) {
    const depth = requestDepth();
    for (let i = runFloor; i < depth; i++) {
        const text = requestText(requestAt(i));
        let kept = builtBy.get(text);
        if (kept === undefined) builtBy.set(text, kept = []);
        if (!kept.includes(art)) kept.push(art);
    }
}

/** The names of every piece of art registered so far. */
export function artNames() : string[] {
    return [...registry.keys()];
}

/**
 * Makes a request's pictures, as a worker will: finds its art by name, calls it with the request's arguments while
 * answering the request, paints every art sprite made meanwhile, and hands back the keys of the pictures made (those
 * made for the first time: a key made already is not made again).
 */
export function runRequest(request : PictureRequest) : string[] {
    return run(request).made;
}

/** Runs a request (as `runRequest` does) and hands back every picture it reaches, made now or before, each once: the request's pictures. */
export function answerRequest(request : PictureRequest) : string[] {
    return run(request).reached;
}

/** What running a request did: the keys made for the first time, and every key reached. */
interface RequestRun {
    readonly made : string[];
    readonly reached : string[];
}

function run(request : PictureRequest) : RequestRun {
    const make = request.art === EngineArt.FIXED ? paintFixed : request.art === EngineArt.IMAGE ? paintImage : registry.get(request.art);
    if (make === undefined) throw new Error(`No art is named '${request.art}'`);
    const outerKeys = startCollecting();
    const outerReached = startReaching();
    const outerInside = enterOwnRun();
    const outerFloor = runFloor;
    runFloor = requestDepth();
    const text = requestText(request);
    let made : string[] = [];
    let reached : string[] = [];
    try {
        withRequest(request, () => {
            (make as (...args : readonly PlainValue[]) => unknown)(...request.args);
            const kept = builtBy.get(text);
            if (kept !== undefined) for (let i = 0; i < kept.length; i++) kept[i].texture();
        });
    } finally {
        runFloor = outerFloor;
        leaveOwnRun(outerInside);
        reached = stopReaching(outerReached);
        made = stopCollecting(outerKeys);
    }
    return { made, reached };
}

function paintFixed(key : PlainValue) : Texture {
    const found = typeof key === 'string' ? fixed.get(key) : undefined;
    if (found === undefined) throw new Error(`No fixed art has the key ${JSON.stringify(key)}`);
    return found.texture();
}

/** The picture a source names: made already, or made now by running its request. */
export function pictureFor(source : PictureSource) : Texture {
    const made = pictureByKey(source.key);
    if (made !== null) return made;
    runRequest(source.request);
    const now = pictureByKey(source.key);
    if (now === null) throw new Error(`Running ${source.request.art} made no picture '${source.key}'`);
    return now;
}
