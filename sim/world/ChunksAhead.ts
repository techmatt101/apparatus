import { chunkId, chunkKey } from '../../contract/world/constants';
import { ChunkData } from '../../contract/world/chunk';
import { Signal } from '../util/Signal';

/** Where a chunk is, by chunk (cx, cy). */
export class ChunkSpot {
    cx : number = 0;
    cy : number = 0;
    /** How far it is from where it's measured from (for picking the nearest first). */
    distance : number = 0;
}

/**
 * Chunks made before they're wanted, waiting for the streamer to load them (see ChunkStreamer.prepareAhead): each just
 * as the seed makes it, never loaded or seen by anyone, taken once and then gone. It holds data and nothing else: who
 * made a chunk, and where (here, between frames, or another instance of the game decoding what it sent), is nothing to it
 * or to the streamer, so long as it's what generating that chunk from the seed gives.
 */
export class ChunksAhead<D extends ChunkData> {
    private readonly byKey : Map<i32, D> = new Map<i32, D>();
    private readonly list : D[] = [];
    /** A chunk was kept: whoever works things out from a chunk as it loads may work them out for it now, ahead, so long as what they work out is the same whenever they do. */
    readonly kept : Signal<D> = new Signal<D>();

    get count() : i32 {
        return this.list.length;
    }

    has(cx : number, cy : number) : boolean {
        return this.byKey.has(chunkId(cx, cy));
    }

    /** The chunk kept at this place in the list (oldest first), for 0 <= i < count. */
    at(i : i32) : D {
        return this.list[i];
    }

    /** Whether a chunk is kept for this place, by its `chunkId`. */
    hasId(id : i32) : boolean {
        return this.byKey.has(id);
    }

    /** Keeps a chunk made ahead, for its place. */
    keep(chunk : D) : void {
        const id = chunkId(chunk.cx, chunk.cy);
        if (this.byKey.has(id)) return;
        // Its key, as loading it will write it: the very value, so whatever's worked out from it ahead is as it would be.
        chunk.key = chunkKey(chunk.cx, chunk.cy);
        this.byKey.set(id, chunk);
        this.list.push(chunk);
        this.kept.emit(chunk);
    }

    /** The chunk made ahead for (cx, cy), taken (no longer kept), or null if none was. */
    take(cx : number, cy : number) : D | null {
        const id = chunkId(cx, cy);
        if (!this.byKey.has(id)) return null;
        const chunk = this.byKey.get(id)!;
        this.byKey.delete(id);
        this.list.splice(this.list.indexOf(chunk), 1);
        return chunk;
    }

    /** Lets go of every chunk kept outside these bounds (inclusive, in chunks). */
    forgetOutside(minCx : number, maxCx : number, minCy : number, maxCy : number) : void {
        const list = this.list;
        for (let i = list.length - 1; i >= 0; i--) {
            const chunk = list[i];
            if (chunk.cx >= minCx && chunk.cx <= maxCx && chunk.cy >= minCy && chunk.cy <= maxCy) continue;
            this.byKey.delete(chunkId(chunk.cx, chunk.cy));
            list.splice(i, 1);
        }
    }

    clear() : void {
        this.byKey.clear();
        this.list.length = 0;
    }
}
