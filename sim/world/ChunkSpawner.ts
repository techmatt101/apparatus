import { Entity } from '../core/Entity';
import { Pool, PoolFactory } from '../util/Pool';
import { Listener } from '../util/Signal';
import { ChunkSource } from './ChunkStreamer';
import { ChunkData } from '../../contract/world/chunk';
import { chunkId } from '../../contract/world/constants';

/** How many spawns a chunk may have under one spawner: a spawn's index is below it (see spawnKey). */
export const SPAWNS_PER_CHUNK : i32 = 65536;

/**
 * A number for the `index`th spawn of the chunk at (cx, cy), the same in both builds (a whole number below 2^47, so an
 * f64 holds it exactly): what a ChunkSpawner remembers a spawn under, and what a game's own spawn rules can use.
 */
export function spawnKey(cx : number, cy : number, index : i32) : number {
    return f64(chunkId(cx, cy)) * SPAWNS_PER_CHUNK + f64(index);
}

/**
 * Sets out a thing at each of a chunk's spawns as the chunk loads, from a pool, and takes them up again as it unloads,
 * remembering what it must of each spawn (`S`, a small class of the game's: a lamp's place and whether it's broken)
 * under its spawnKey, so the spawn comes back as it was left when its chunk loads again. A game extends it for each
 * kind of thing (lamps, wall lights): how many spawns a chunk has, how a thing is fitted to its spawn, and what's
 * remembered of it. It listens to the chunks once `listen` is called, and creates nothing until a chunk loads.
 */
export abstract class ChunkSpawner<D extends ChunkData, S> {
    private readonly pool : Pool<Entity>;
    /** The things set out in each chunk loaded, by chunkId. */
    private readonly placedByChunk : Map<i32, Entity[]> = new Map<i32, Entity[]>();
    private readonly keyOf : Map<Entity, number> = new Map<Entity, number>();
    private readonly remembered : Map<number, S> = new Map<number, S>();

    /** `factory` makes a new thing (and puts it in the level) when the pool has none spare (see Pool for `lastReleasedFirst`). */
    constructor(factory : PoolFactory<Entity>, lastReleasedFirst : boolean = false) {
        this.pool = new Pool<Entity>(factory, 0, lastReleasedFirst);
    }

    /** Hears `chunks` load and unload from now on, and sets out the spawns of those loaded already. */
    listen(chunks : ChunkSource<D>) : void {
        chunks.loaded.on(new SpawnerHearsLoad<D, S>(this));
        chunks.unloaded.on(new SpawnerHearsUnload<D, S>(this));
        const loaded = chunks.chunks();
        for (let i = 0; i < loaded.length; i++) this.place(loaded[i]);
    }

    /** How many spawns the chunk has. */
    abstract spawnCount(chunk : D) : i32;

    /** Fits a thing from the pool to the chunk's `index`th spawn, as it was left if anything's remembered of it. */
    abstract fit(thing : Entity, chunk : D, index : i32, remembered : S | null) : void;

    /** What to remember of a thing as its chunk unloads (given what was remembered before, if anything), or null to forget it. */
    abstract remember(thing : Entity, remembered : S | null) : S | null;

    /** Whether the chunk's `index`th spawn is left empty this time: none is unless the game says. */
    skips(chunk : D, index : i32, remembered : S | null) : boolean {
        return false;
    }

    /** What's remembered of the chunk's `index`th spawn, if anything. */
    rememberedAt(cx : number, cy : number, index : i32) : S | null {
        const key = spawnKey(cx, cy, index);
        return this.remembered.has(key) ? this.remembered.get(key)! : null;
    }

    /** Sets out a thing at each of a chunk's spawns (as the chunk loads). */
    place(chunk : D) : void {
        const count = this.spawnCount(chunk);
        if (count === 0) return;
        const placed : Entity[] = [];
        for (let i : i32 = 0; i < count; i++) {
            const key = spawnKey(chunk.cx, chunk.cy, i);
            const remembered : S | null = this.remembered.has(key) ? this.remembered.get(key)! : null;
            if (this.skips(chunk, i, remembered)) continue;
            const thing = this.pool.acquire();
            this.fit(thing, chunk, i, remembered);
            this.keyOf.set(thing, key);
            placed.push(thing);
        }
        this.placedByChunk.set(chunkId(chunk.cx, chunk.cy), placed);
    }

    /** Takes a chunk's things up again, remembering what's to be remembered of each (as the chunk unloads). */
    remove(chunk : D) : void {
        const id = chunkId(chunk.cx, chunk.cy);
        if (!this.placedByChunk.has(id)) return;
        const placed = this.placedByChunk.get(id)!;
        for (let i = 0; i < placed.length; i++) {
            const thing = placed[i];
            if (this.keyOf.has(thing)) {
                const key = this.keyOf.get(thing)!;
                const before : S | null = this.remembered.has(key) ? this.remembered.get(key)! : null;
                const kept = this.remember(thing, before);
                if (kept !== null) this.remembered.set(key, kept);
                else if (before !== null) this.remembered.delete(key);
                this.keyOf.delete(thing);
            }
            thing.release();
        }
        this.placedByChunk.delete(id);
    }
}

class SpawnerHearsLoad<D extends ChunkData, S> extends Listener<D> {
    private readonly spawner : ChunkSpawner<D, S>;

    constructor(spawner : ChunkSpawner<D, S>) {
        super();
        this.spawner = spawner;
    }

    hear(chunk : D) : void {
        this.spawner.place(chunk);
    }
}

class SpawnerHearsUnload<D extends ChunkData, S> extends Listener<D> {
    private readonly spawner : ChunkSpawner<D, S>;

    constructor(spawner : ChunkSpawner<D, S>) {
        super();
        this.spawner = spawner;
    }

    hear(chunk : D) : void {
        this.spawner.remove(chunk);
    }
}
