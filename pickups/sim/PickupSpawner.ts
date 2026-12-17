import { Random } from '../../contract/math/random';
import { Entity } from '../../sim/core/Entity';
import { TopDownLevel } from '../../sim/core/level/TopDownLevel';
import { Pool, PoolFactory } from '../../sim/util/Pool';
import { ChunkData } from '../../contract/world/chunk';
import { spawnPickup } from './pickup';
import { Listener } from '../../sim/util/Signal';
import { SaveKind, SaveValue, SaveWriter } from '../../sim/save/SaveWriter';

/** What a spawner's pickups are: where they lie in a chunk, what each is, how it looks and what collecting it does. */
export abstract class PickupKind<T, D extends ChunkData = ChunkData> {
    /** Where they lie in a chunk, as world x, y pairs. */
    abstract spotsIn(chunk : D) : Float32Array;
    abstract variantAt(chunk : D, spotIndex : number) : T;
    abstract dress(pickup : Entity, variant : T) : void;
    abstract isWanted() : boolean;
    /** Whether the player can take one right now. When they can't, it stays where it is. */
    abstract canCollect() : boolean;
    abstract collected(variant : T, x : number, y : number) : void;
}

/** Writes what a dropped pickup is into a save, and reads it back: for a spawner whose save keeps what's dropped. */
export abstract class DroppedVariants<T> {
    abstract write(writer : SaveWriter, variant : T) : void;
    abstract read(saved : SaveValue) : T;
}

const TAKEN = 'taken';
const DROPPED = 'dropped';

/** Hears a pickup collected, for its spawner. */
class Collects<T, D extends ChunkData> extends Listener<Entity> {
    private readonly spawner : PickupSpawner<T, D>;

    constructor(spawner : PickupSpawner<T, D>) {
        super();
        this.spawner = spawner;
    }

    hear(pickup : Entity) : void {
        this.spawner.collect(pickup);
    }
}

export class PickupSpawner<T, D extends ChunkData = ChunkData> {
    readonly pickups : Entity[] = [];

    private kind : PickupKind<T, D>;
    private pool! : Pool<Entity>;
    private variantOf : Map<Entity, T> = new Map<Entity, T>();
    private keyOf : Map<Entity, string> = new Map<Entity, string>();
    private byChunk : Map<string, Entity[]> = new Map<string, Entity[]>();
    private takenKeys : Set<string> = new Set<string>();
    /** The keys of takenKeys, in the order the set keeps them. */
    private takenList : string[] = [];
    private level : TopDownLevel<D>;

    /**
     * `random` moves each pickup's animator (the world's animationRandom). `create` makes each pickup entity the pool needs (a plain
     * pickup without it), telling the listener it's given when the player collects it.
     */
    constructor(level : TopDownLevel<D>, random : Random, kind : PickupKind<T, D>,
        create : (onCollected : Listener<Entity>, random : Random) => Entity = spawnPickup) {
        this.kind = kind;
        this.level = level;
        this.pool = new Pool<Entity>(new PickupMaker<T, D>(this, random, create));
        const chunks = level.getChunks();
        chunks.loaded.on(new PlacesPickups<T, D>(this));
        chunks.unloaded.on(new RemovesPickups<T, D>(this));
        const loaded = chunks.chunks();
        for (let i = 0; i < loaded.length; i++) {
            this.place(loaded[i]);
        }
    }

    drop(x : number, y : number, variant : T) : Entity {
        const pickup = this.pool.acquire();
        pickup.pos.set(x, y);
        this.kind.dress(pickup, variant);
        this.variantOf.set(pickup, variant);
        return pickup;
    }

    /**
     * Takes a pickup off the floor without the player collecting it (someone else grabs it, say). Returns what it was, or
     * `none` if it's already gone (the caller's "nothing" for its sort of pickup, such as NO_CAKE).
     */
    take(pickup : Entity, none : T) : T {
        if (!pickup.active || !this.variantOf.has(pickup)) return none;
        const variant = this.variantOf.get(pickup) as T;
        this.takeAway(pickup);
        return variant;
    }

    /** Takes a pickup off the floor without the player collecting it, as `take` does, for a caller that has no need of what it was. */
    takeAway(pickup : Entity) : void {
        if (!pickup.active || !this.variantOf.has(pickup)) return;
        if (this.keyOf.has(pickup)) this.markTaken(this.keyOf.get(pickup)!);
        this.release(pickup);
    }

    /**
     * For a saved game, `{ "taken": [key, ...] }`: which of its spots have been emptied; and, given how to
     * write what each is, `"dropped": [[x, y, variant], ...]`: whatever's lying where it was dropped
     * (fumbled, knocked from the player's hands).
     */
    save(writer : SaveWriter, dropped : DroppedVariants<T> | null = null) : void {
        writer.beginObject().key(TAKEN).beginArray();
        const taken = this.takenList;
        for (let i = 0; i < taken.length; i++) writer.string(taken[i]);
        writer.endArray();
        if (dropped !== null) {
            writer.key(DROPPED).beginArray();
            for (let i = 0; i < this.pickups.length; i++) {
                const pickup = this.pickups[i];
                if (!pickup.active || this.keyOf.has(pickup) || !this.variantOf.has(pickup)) continue;
                writer.beginArray().number(pickup.pos.x).number(pickup.pos.y);
                dropped.write(writer, this.variantOf.get(pickup) as T);
                writer.endArray();
            }
            writer.endArray();
        }
        writer.endObject();
    }

    /** Back as a saved game left them: the emptied spots stay empty (in the chunks already loaded too), and what was dropped lies where it fell. */
    restore(saved : SaveValue, dropped : DroppedVariants<T> | null = null) : void {
        const taken = saved.field(TAKEN);
        if (taken !== null) {
            for (let i = 0; i < taken.length; i++) this.markTaken(taken.at(i).text);
        }
        this.refresh();
        const entries = saved.field(DROPPED);
        if (entries === null || dropped === null || entries.kind !== SaveKind.ARRAY) return;
        for (let j = 0; j < entries.length; j++) {
            const entry = entries.at(j);
            this.drop(entry.at(0).number, entry.at(1).number, dropped.read(entry.at(2)));
        }
    }

    /** Sets out the loaded chunks' pickups afresh, for when what lies at a spot (or whether anything does) has changed under them. Dropped ones stay. */
    refresh() : void {
        const chunks = this.level.getChunks().chunks();
        for (let i = 0; i < chunks.length; i++) {
            this.remove(chunks[i]);
            this.place(chunks[i]);
        }
    }

    clear() : void {
        const pickups = this.pickups;
        for (let i = 0; i < pickups.length; i++) {
            if (pickups[i].active) {
                this.release(pickups[i]);
            }
        }
    }

    /** Sets out a chunk's pickups (as it loads), less those already taken. */
    place(chunk : D) : void {
        if (!this.kind.isWanted()) return;
        const spots = this.kind.spotsIn(chunk);
        const placed : Entity[] = [];
        for (let i = 0; i < spots.length; i += 2) {
            const key = `${chunk.key}:${(i32(i / 2)).toString()}`;
            if (this.takenKeys.has(key)) continue;
            const variant = this.kind.variantAt(chunk, i32(i / 2));
            const pickup = this.pool.acquire();
            pickup.pos.set(spots[i], spots[i + 1]);
            this.kind.dress(pickup, variant);
            this.variantOf.set(pickup, variant);
            this.keyOf.set(pickup, key);
            placed.push(pickup);
        }
        this.byChunk.set(chunk.key, placed);
    }

    /** Takes a chunk's own pickups up again (as it unloads). */
    remove(chunk : D) : void {
        if (!this.byChunk.has(chunk.key)) return;
        const pickups = this.byChunk.get(chunk.key)!;
        const ownKeyPrefix = `${chunk.key}:`;
        for (let i = 0; i < pickups.length; i++) {
            if (this.keyOf.has(pickups[i]) && this.keyOf.get(pickups[i])!.startsWith(ownKeyPrefix)) {
                this.release(pickups[i]);
            }
        }
        this.byChunk.delete(chunk.key);
    }

    /** The player walked over it: it's theirs, if they can take it now. */
    collect(pickup : Entity) : void {
        if (!pickup.active || !this.kind.canCollect()) return;
        if (this.keyOf.has(pickup)) this.markTaken(this.keyOf.get(pickup)!);
        const variant = this.variantOf.get(pickup) as T;
        this.release(pickup);
        this.kind.collected(variant, pickup.pos.x, pickup.pos.y);
    }

    /** Makes a pickup for the pool (by way of PickupMaker), keeping it among `pickups`. */
    made(pickup : Entity) : void {
        this.level.addEntity(pickup);
        this.pickups.push(pickup);
    }

    private markTaken(key : string) : void {
        if (this.takenKeys.has(key)) return;
        this.takenKeys.add(key);
        this.takenList.push(key);
    }

    private release(pickup : Entity) : void {
        pickup.release();
        this.keyOf.delete(pickup);
        this.variantOf.delete(pickup);
    }
}

/** Makes the spawner's pooled pickups. */
class PickupMaker<T, D extends ChunkData> extends PoolFactory<Entity> {
    private readonly spawner : PickupSpawner<T, D>;
    private readonly random : Random;
    private readonly make : (onCollected : Listener<Entity>, random : Random) => Entity;

    constructor(spawner : PickupSpawner<T, D>, random : Random, make : (onCollected : Listener<Entity>, random : Random) => Entity) {
        super();
        this.spawner = spawner;
        this.random = random;
        this.make = make;
    }

    create() : Entity {
        const make = this.make;
        const pickup = make(new Collects<T, D>(this.spawner), this.random);
        this.spawner.made(pickup);
        return pickup;
    }
}

class PlacesPickups<T, D extends ChunkData> extends Listener<D> {
    private readonly spawner : PickupSpawner<T, D>;

    constructor(spawner : PickupSpawner<T, D>) {
        super();
        this.spawner = spawner;
    }

    hear(chunk : D) : void {
        this.spawner.place(chunk);
    }
}

class RemovesPickups<T, D extends ChunkData> extends Listener<D> {
    private readonly spawner : PickupSpawner<T, D>;

    constructor(spawner : PickupSpawner<T, D>) {
        super();
        this.spawner = spawner;
    }

    hear(chunk : D) : void {
        this.spawner.remove(chunk);
    }
}
