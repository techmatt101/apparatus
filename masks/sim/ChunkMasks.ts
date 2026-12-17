import { CHUNK_SIZE, chunkId } from '../../contract/world/constants';
import { ChunkData } from '../../contract/world/chunk';
import { ChunkSource, chunkIndexOf } from '../../sim/world/ChunkStreamer';
import { Camera } from '../../sim/view/Camera';
import { Listener } from '../../sim/util/Signal';
import { PolygonFill } from './PolygonFill';

/** How many world pixels across a mask's pixel is, unless said: a chunk's mask is then 96 pixels a side. */
export const WORLD_PIXELS_PER_MASK_PIXEL : number = 7;

/** A polygon has at least three points: six numbers. */
const FEWEST_POLYGON_FLOATS : i32 = 6;

/**
 * One chunk's mask: a square of bytes, one a pixel (0 not yet marked, `SEEN` marked), laid over the chunk from its top
 * left, row by row, so a client can show it as a one-byte data picture. Its `version` moves on each time it is marked, so
 * a client copies it again only then.
 */
export class ChunkMask {
    /** Its number among its ChunkMasks' masks, from 1: for a client to know its picture by. */
    readonly id : i32;
    /** The chunk it lies over. */
    readonly cx : i32;
    readonly cy : i32;
    /** The chunk's top left in the world. */
    readonly left : number;
    readonly top : number;
    /** Its pixels, `size` by `size`, row by row. */
    readonly pixels : Uint8Array;
    /** How many times it has been marked. */
    version : i32 = 0;

    constructor(id : i32, cx : i32, cy : i32, size : i32) {
        this.id = id;
        this.cx = cx;
        this.cy = cy;
        this.left = f64(cx) * CHUNK_SIZE;
        this.top = f64(cy) * CHUNK_SIZE;
        this.pixels = new Uint8Array(size * size);
    }
}

/**
 * A low resolution mask for each chunk that has been marked (what has been seen of the map, say), kept while its chunk is
 * unloaded and given back as it was when the chunk loads again. Marks are made only on loaded chunks (`reveal`); the masks
 * of loaded chunks in view are listed with their top left corners (`inView`) into a list the caller keeps, so neither
 * allocates once a chunk has its mask. Keyed by `chunkId(cx, cy)`.
 */
export class ChunkMasks<D extends ChunkData = ChunkData> {
    /** How many world pixels across a mask's pixel is. */
    readonly pixelSize : number;
    /** How many pixels a mask is a side. */
    readonly size : i32;
    private readonly chunks : ChunkSource<D>;
    private readonly live : Map<i32, ChunkMask> = new Map<i32, ChunkMask>();
    private readonly stored : Map<i32, ChunkMask> = new Map<i32, ChunkMask>();
    private readonly fill : PolygonFill = new PolygonFill();
    private nextId : i32 = 1;

    /** Listens to `chunks` from now on, to keep a chunk's mask while it's away. */
    constructor(chunks : ChunkSource<D>, pixelSize : number = WORLD_PIXELS_PER_MASK_PIXEL) {
        this.chunks = chunks;
        this.pixelSize = pixelSize;
        this.size = i32(CHUNK_SIZE / pixelSize);
        chunks.loaded.on(new RestoresMask<D>(this));
        chunks.unloaded.on(new StoresMask<D>(this));
    }

    /** How many chunks have a mask, loaded or not. */
    get count() : i32 {
        return this.live.size + this.stored.size;
    }

    /**
     * Marks every pixel a polygon covers (`floats` numbers of `points`, x then y for each point, in the world) on the mask of
     * each loaded chunk its bounds reach, making a chunk's mask the first time: each mask reached moves its version on. A
     * polygon of fewer than three points marks nothing.
     */
    reveal(points : Float32Array, floats : i32) : void {
        if (floats < FEWEST_POLYGON_FLOATS) return;
        let minX : number = Infinity, minY : number = Infinity, maxX : number = -Infinity, maxY : number = -Infinity;
        for (let i = 0; i < floats; i += 2) {
            const x : number = points[i], y : number = points[i + 1];
            minX = Math.min(minX, x);
            maxX = Math.max(maxX, x);
            minY = Math.min(minY, y);
            maxY = Math.max(maxY, y);
        }
        const lastCy = chunkIndexOf(maxY), lastCx = chunkIndexOf(maxX);
        for (let cy = chunkIndexOf(minY); cy <= lastCy; cy++) {
            for (let cx = chunkIndexOf(minX); cx <= lastCx; cx++) {
                if (this.chunks.chunkAt(cx, cy) === null) continue;
                const mask = this.maskFor(i32(cx), i32(cy));
                this.fill.fill(mask.pixels, this.size, points, floats, mask.left, mask.top, this.pixelSize);
                mask.version++;
            }
        }
    }

    /**
     * The masks of the loaded chunks any of which the camera shows, in the order the chunks were loaded, put in `out` (emptied
     * first) and returned. Allocates nothing once `out` has held as many.
     */
    inView(camera : Camera, out : ChunkMask[]) : ChunkMask[] {
        out.length = 0;
        const loaded = this.chunks.chunks();
        const live = this.live;
        for (let i = 0; i < loaded.length; i++) {
            const id = chunkId(loaded[i].cx, loaded[i].cy);
            if (!live.has(id)) continue;
            const mask = live.get(id)!;
            if (camera.isChunkInCurrentView(mask.cx, mask.cy)) out.push(mask);
        }
        return out;
    }

    /** The mask of the chunk at (cx, cy), loaded or not, or null if it has none. */
    maskAt(cx : i32, cy : i32) : ChunkMask | null {
        const id = chunkId(cx, cy);
        if (this.live.has(id)) return this.live.get(id)!;
        if (this.stored.has(id)) return this.stored.get(id)!;
        return null;
    }

    /** A chunk has loaded: its mask, if it has one, is live again. */
    restore(cx : i32, cy : i32) : ChunkMask | null {
        const id = chunkId(cx, cy);
        if (!this.stored.has(id)) return null;
        const mask = this.stored.get(id)!;
        this.stored.delete(id);
        this.live.set(id, mask);
        return mask;
    }

    /** A chunk has unloaded: its mask, if it has one, is kept until it loads again. */
    store(cx : i32, cy : i32) : void {
        const id = chunkId(cx, cy);
        if (!this.live.has(id)) return;
        this.stored.set(id, this.live.get(id)!);
        this.live.delete(id);
    }

    private maskFor(cx : i32, cy : i32) : ChunkMask {
        const id = chunkId(cx, cy);
        if (this.live.has(id)) return this.live.get(id)!;
        const restored = this.restore(cx, cy);
        if (restored !== null) return restored;
        const mask = new ChunkMask(this.nextId++, cx, cy, this.size);
        this.live.set(id, mask);
        return mask;
    }
}

/** Gives a chunk that has loaded its mask back. */
class RestoresMask<D extends ChunkData> extends Listener<D> {
    private readonly masks : ChunkMasks<D>;

    constructor(masks : ChunkMasks<D>) {
        super();
        this.masks = masks;
    }

    hear(chunk : D) : void {
        this.masks.restore(i32(chunk.cx), i32(chunk.cy));
    }
}

/** Keeps the mask of a chunk that has unloaded. */
class StoresMask<D extends ChunkData> extends Listener<D> {
    private readonly masks : ChunkMasks<D>;

    constructor(masks : ChunkMasks<D>) {
        super();
        this.masks = masks;
    }

    hear(chunk : D) : void {
        this.masks.store(i32(chunk.cx), i32(chunk.cy));
    }
}
