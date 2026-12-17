import { randomInt, Random } from '../../contract/math/random';

/**
 * The kernel of laying a world out as rectangles of chunks: rects butted up against each other, a
 * spanning tree over each one's chunks so they all join up, and the keys of the edges between chunks.
 */

/**
 * The two kinds of chunk edge, as edge keys name them: a HORIZONTAL_EDGE (cx, cy) runs between chunk
 * (cx, cy - 1) and (cx, cy); a VERTICAL_EDGE between (cx - 1, cy) and (cx, cy).
 */
export const HORIZONTAL_EDGE : number = 1;
export const VERTICAL_EDGE : number = 2;

/** A chunk, by its coordinates. */
export class ChunkCoords {
    cx : number = 0;
    cy : number = 0;
}

function chunkAt(cx : number, cy : number) : ChunkCoords {
    const chunk = new ChunkCoords();
    chunk.cx = cx;
    chunk.cy = cy;
    return chunk;
}

/** A rectangle of chunks: (x, y) its top left chunk, width and height in chunks. */
export class ChunkRect {
    x! : number;
    y! : number;
    width! : number;
    height! : number;
}

/** An edge's key, the same text under asc as in JavaScript (whole numbers only: asc writes a number as `3.0`). */
export function edgeKey(orientation : number, cx : number, cy : number) : string {
    return `${i32(orientation)},${i32(cx)},${i32(cy)}`;
}

/** A chunk's key as a whole number, for a set or map of chunks (any chunk within 32,000 of the middle either way). */
export function chunkCoordsKey(cx : number, cy : number) : i32 {
    return i32(cy) * 65536 + i32(cx);
}

/** Says which chunks something may be in or pass through: a small named class beside its user. */
export interface ChunkTest {
    allows(cx : number, cy : number) : boolean;
}

/** Allows every chunk. */
export class EveryChunk implements ChunkTest {
    allows(cx : number, cy : number) : boolean {
        return true;
    }
}

/** Allows every chunk but one. */
export class AllButChunk implements ChunkTest {
    private cx : number;
    private cy : number;

    constructor(cx : number, cy : number) {
        this.cx = cx;
        this.cy = cy;
    }

    allows(cx : number, cy : number) : boolean {
        return cx !== this.cx || cy !== this.cy;
    }
}

export function overlaps(a : ChunkRect, b : ChunkRect) : boolean {
    return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

export function contains(rect : ChunkRect, cx : number, cy : number) : boolean {
    return cx >= rect.x && cx < rect.x + rect.width && cy >= rect.y && cy < rect.y + rect.height;
}

/** Which way one rect is butted up against another. */
export enum ChunkDirection {
    RIGHT,
    LEFT,
    DOWN,
    UP,
}
export const CHUNK_DIRECTIONS : ChunkDirection[] = [ChunkDirection.RIGHT, ChunkDirection.DOWN, ChunkDirection.LEFT, ChunkDirection.UP];

export function shuffled<T>(items : readonly T[], random : Random) : T[] {
    const result = items.slice();
    for (let i = result.length - 1; i > 0; i--) {
        const j = i32(randomInt(random, 0, i));
        const swapped = result[i];
        result[i] = result[j];
        result[j] = swapped;
    }
    return result;
}

/** Ways to butt a new rect of this size up against `from`, sharing at least two chunks of edge where they can. */
export function placements(from : ChunkRect, width : number, height : number, direction : ChunkDirection, random : Random) : ChunkRect[] {
    const isSideways = direction === ChunkDirection.RIGHT || direction === ChunkDirection.LEFT;
    const along = isSideways ? height : width;
    const fromAlong = isSideways ? from.height : from.width;
    const minShare = Math.min(Math.min(2, along), fromAlong);
    const offsets : number[] = [];
    for (let offset = minShare - along; offset <= fromAlong - minShare; offset++) offsets.push(offset);
    const order = shuffled(offsets, random);
    const rects : ChunkRect[] = [];
    for (let i = 0; i < order.length; i++) {
        const offset = order[i];
        const rect = new ChunkRect();
        if (direction === ChunkDirection.RIGHT) {
            rect.x = from.x + from.width;
            rect.y = from.y + offset;
        } else if (direction === ChunkDirection.LEFT) {
            rect.x = from.x - width;
            rect.y = from.y + offset;
        } else if (direction === ChunkDirection.DOWN) {
            rect.x = from.x + offset;
            rect.y = from.y + from.height;
        } else {
            rect.x = from.x + offset;
            rect.y = from.y - height;
        }
        rect.width = width;
        rect.height = height;
        rects.push(rect);
    }
    return rects;
}

/** How many chunks of edge two rects share (0 if they don't touch). */
export function sharedEdge(a : ChunkRect, b : ChunkRect) : number {
    if (a.x + a.width === b.x || b.x + b.width === a.x) {
        return Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
    }
    if (a.y + a.height === b.y || b.y + b.height === a.y) {
        return Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
    }
    return 0;
}

/** The four steps from a chunk to its neighbours, in the order the spanning tree shuffles them from. */
const STEP_X : number[] = [1, -1, 0, 0];
const STEP_Y : number[] = [0, 0, 1, -1];
const STEPS : i32[] = [0, 1, 2, 3];

/**
 * A random spanning tree over a rect's chunks, so every chunk in it joins up, its edges added to `edges` by edgeKey. Grown depth first
 * it winds about in long runs with few tips; `isBranchy` grows it on from any chunk reached so far
 * instead, which branches it out into many short arms, each with a tip that can be a dead end.
 * Chunks `keptIn` turns away are left out of it altogether.
 */
export function spanningTree(rect : ChunkRect, random : Random, edges : Set<string>, isBranchy : boolean = false, keptIn : ChunkTest = new EveryChunk()) : void {
    const seen = new Set<i32>();
    let start = randomChunkOf(rect, random);
    while (!keptIn.allows(start.cx, start.cy)) start = randomChunkOf(rect, random);
    const stack : ChunkCoords[] = [start];
    seen.add(chunkCoordsKey(start.cx, start.cy));
    while (stack.length > 0) {
        const at = isBranchy ? i32(randomInt(random, 0, stack.length - 1)) : stack.length - 1;
        const current = stack[at];
        const steps = shuffled(STEPS, random);
        let next : ChunkCoords | null = null;
        for (let i = 0; i < steps.length; i++) {
            const cx = current.cx + STEP_X[steps[i]], cy = current.cy + STEP_Y[steps[i]];
            if (contains(rect, cx, cy) && keptIn.allows(cx, cy) && !seen.has(chunkCoordsKey(cx, cy))) {
                next = chunkAt(cx, cy);
                break;
            }
        }
        if (next === null) {
            stack.splice(at, 1);
            continue;
        }
        seen.add(chunkCoordsKey(next.cx, next.cy));
        edges.add(next.cx !== current.cx
            ? edgeKey(VERTICAL_EDGE, Math.max(next.cx, current.cx), next.cy)
            : edgeKey(HORIZONTAL_EDGE, next.cx, Math.max(next.cy, current.cy)));
        stack.push(next);
    }
}

/** A chunk of the rect at random: its column rolled, then its row. */
function randomChunkOf(rect : ChunkRect, random : Random) : ChunkCoords {
    const cx = rect.x + randomInt(random, 0, rect.width - 1);
    return chunkAt(cx, rect.y + randomInt(random, 0, rect.height - 1));
}

/** A chunk of the rect that `allowed` allows, rolled for up to 32 times, or failing that its bottom right chunk. */
export function randomChunkIn(rect : ChunkRect, random : Random, allowed : ChunkTest) : ChunkCoords {
    for (let tries = 0; tries < 32; tries++) {
        const chunk = randomChunkOf(rect, random);
        if (allowed.allows(chunk.cx, chunk.cy)) return chunk;
    }
    return chunkAt(rect.x + rect.width - 1, rect.y + rect.height - 1);
}

/** Whether `a` is chunk (cx, cy). */
export function isSameChunk(a : ChunkCoords, cx : number, cy : number) : boolean {
    return a.cx === cx && a.cy === cy;
}
