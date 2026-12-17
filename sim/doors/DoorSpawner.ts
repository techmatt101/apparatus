import { Entity } from '../core/Entity';
import { fitDoor, PLAIN_DOORS, spawnDoor, DoorStyle } from './DoorFactory';
import { TopDownLevel } from '../core/level/TopDownLevel';
import { Pool, PoolFactory } from '../util/Pool';
import { Listener, Listener0, Signal } from '../util/Signal';
import { chunkIndexOf } from '../world/ChunkStreamer';
import { chunkId } from '../../contract/world/constants';
import { distanceToBox } from '../geometry/overlap';
import { IVector } from '../../contract/world/IVector';
import { ChunkData, ChunkDoor } from '../../contract/world/chunk';

/** How a DoorSpawner's doors act, as they always have unless a game says otherwise. */
export class DoorSpawnerOptions {
    /** Someone using a door shuts it again when it's open (Door.togglesWhenUsed). */
    togglesWhenUsed : boolean = false;
    /** Shutting a door puts whoever shuts it just clear of the doorway first (Door.pushesOutOf). */
    pushesCloserOut : boolean = false;
    /** Its doors show their open or shut frame at once, with no swing (Door.snaps). */
    snaps : boolean = false;
}

/** Hangs a door in every doorway of the chunks loaded, from a pool, styled as the game says (see DoorStyle). */
export class DoorSpawner<D extends ChunkData = ChunkData> {
    /** Announces a door swinging open, or shut again, once it's remembered as such. */
    readonly swung : Signal<Entity> = new Signal<Entity>();
    /** Announces someone trying a locked door. */
    readonly rattled : Signal<Entity> = new Signal<Entity>();
    /** Announces someone bumping a door that's still hidden (see Door.isHidden). */
    readonly knocked : Signal<Entity> = new Signal<Entity>();

    private pool! : Pool<Entity>;
    private style : DoorStyle;
    readonly options : DoorSpawnerOptions;
    /** Each chunk's doors, by its chunkId. */
    private doorsByChunk : Map<i32, Entity[]> = new Map<i32, Entity[]>();
    /** The keys of doorsByChunk, in the order the map keeps them. */
    private chunkIds : i32[] = [];
    private doorKeyOf : Map<Entity, string> = new Map<Entity, string>();
    /** Every door left open, by chunk and doorway, so it's hung open again when its chunk comes back (and shut, once shut again). */
    private openDoorKeys : Set<string> = new Set<string>();
    /** The keys of openDoorKeys, in the order the set keeps them. */
    private openDoorList : string[] = [];
    private doorwayOf : Map<Entity, ChunkDoor> = new Map<Entity, ChunkDoor>();

    /** Every door standing open (a found hidden one among them), by chunk and doorway: what a saved game keeps of the doors. */
    get openDoors() : string[] {
        return this.openDoorList.slice();
    }

    /**
     * `openDoors` are the doors to hang open from the start (see the getter), as a saved game left them.
     * `style` says how each doorway's door looks and acts (plain, undrawn doors without one), and `options` how every
     * door acts when it's used and shut.
     */
    constructor(level : TopDownLevel<D>, openDoors : string[] = [], style : DoorStyle = PLAIN_DOORS, options : DoorSpawnerOptions | null = null) {
        this.style = style;
        this.options = options !== null ? options : new DoorSpawnerOptions();
        for (let j = 0; j < openDoors.length; j++) {
            this.rememberOpen(openDoors[j]);
        }
        this.pool = new Pool<Entity>(new DoorMaker<D>(this, level));

        const chunks = level.getChunks();
        chunks.loaded.on(new HangsDoors<D>(this));
        chunks.unloaded.on(new TakesDownDoors<D>(this));
        const loaded = chunks.chunks();
        for (let i = 0; i < loaded.length; i++) {
            this.placeDoors(loaded[i]);
        }
    }

    /** Opens whichever door covers this world point, if one does (a locked one just rattles). */
    openDoorAt(x : number, y : number) : boolean {
        const door = this.doorAt(x, y);
        if (door === null) return false;
        door.components.door!.open();
        return true;
    }

    /** The door covering this world point, if one does. */
    doorAt(x : number, y : number) : Entity | null {
        const id = chunkId(chunkIndexOf(x), chunkIndexOf(y));
        if (!this.doorsByChunk.has(id)) return null;
        const doors = this.doorsByChunk.get(id)!;
        for (let i = 0; i < doors.length; i++) {
            const door = doors[i];
            const box = door.geometry;
            const isInside = Math.abs(x - box.pos.x) <= box.width / 2 && Math.abs(y - box.pos.y) <= box.height / 2;
            if (door.active && isInside) return door;
        }
        return null;
    }

    /** Calls `visit` with every door whose chunk is loaded that comes within `radius` of a world point. */
    forEachDoorNear(point : IVector, radius : number, each : Listener<Entity>) : void {
        for (let cy = chunkIndexOf(point.y - radius); cy <= chunkIndexOf(point.y + radius); cy++) {
            for (let cx = chunkIndexOf(point.x - radius); cx <= chunkIndexOf(point.x + radius); cx++) {
                const id = chunkId(cx, cy);
                if (!this.doorsByChunk.has(id)) continue;
                const doors = this.doorsByChunk.get(id)!;
                for (let i = 0; i < doors.length; i++) {
                    if (doors[i].active && distanceToBox(doors[i].geometry, point) <= radius) each.hear(doors[i]);
                }
            }
        }
    }

    /** Every door whose chunk is loaded that passes `test`, given the door and its doorway as its chunk records it. */
    doorsWhere(test : (door : Entity, doorway : ChunkDoor) => boolean) : Entity[] {
        const found : Entity[] = [];
        const chunkIds = this.chunkIds;
        for (let c = 0; c < chunkIds.length; c++) {
            const doors = this.doorsByChunk.get(chunkIds[c])!;
            for (let i = 0; i < doors.length; i++) {
                const door = doors[i];
                if (door.active && this.doorwayOf.has(door) && test(door, this.doorwayOf.get(door)!)) found.push(door);
            }
        }
        return found;
    }

    /** The doorway a door is hung in, as its chunk records it, or null for a door not hung by this spawner. */
    chunkDoorOf(door : Entity) : ChunkDoor | null {
        return this.doorwayOf.has(door) ? this.doorwayOf.get(door)! : null;
    }

    /** Hangs a door in each of a chunk's doorways (as the chunk loads). */
    placeDoors(chunk : D) : void {
        if (chunk.doors.length === 0) return;

        const placed : Entity[] = [];
        for (let i = 0; i < chunk.doors.length; i++) {
            const chunkDoor = chunk.doors[i];
            const doorKey = `${chunk.key}:${i32(chunkDoor.x).toString()},${i32(chunkDoor.y).toString()}`;
            const door = this.pool.acquire();
            fitDoor(door, chunk, chunkDoor, this.openDoorKeys.has(doorKey), this.style);
            this.doorKeyOf.set(door, doorKey);
            this.doorwayOf.set(door, chunkDoor);
            placed.push(door);
        }
        const id = chunkId(chunk.cx, chunk.cy);
        if (!this.doorsByChunk.has(id)) this.chunkIds.push(id);
        this.doorsByChunk.set(id, placed);
    }

    /** Takes a chunk's doors down again (as the chunk unloads). */
    removeDoors(chunk : D) : void {
        const id = chunkId(chunk.cx, chunk.cy);
        if (!this.doorsByChunk.has(id)) return;
        const doors = this.doorsByChunk.get(id)!;
        for (let i = 0; i < doors.length; i++) {
            doors[i].release();
            this.doorKeyOf.delete(doors[i]);
            this.doorwayOf.delete(doors[i]);
        }
        this.doorsByChunk.delete(id);
        this.chunkIds.splice(this.chunkIds.indexOf(id), 1);
    }

    /** Remembers a door as open or shut once it swings, and says so (see swung). */
    noteSwung(door : Entity) : void {
        if (this.doorKeyOf.has(door)) {
            const doorKey = this.doorKeyOf.get(door)!;
            if (door.components.door!.isOpen) {
                this.rememberOpen(doorKey);
            } else if (this.openDoorKeys.has(doorKey)) {
                this.openDoorKeys.delete(doorKey);
                this.openDoorList.splice(this.openDoorList.indexOf(doorKey), 1);
            }
        }
        this.swung.emit(door);
    }

    private rememberOpen(doorKey : string) : void {
        if (this.openDoorKeys.has(doorKey)) return;
        this.openDoorKeys.add(doorKey);
        this.openDoorList.push(doorKey);
    }
}

/** Makes the spawner's pooled doors, each heard swinging, rattling and knocking, and puts it in the level. */
class DoorMaker<D extends ChunkData> extends PoolFactory<Entity> {
    private readonly spawner : DoorSpawner<D>;
    private readonly level : TopDownLevel<D>;

    constructor(spawner : DoorSpawner<D>, level : TopDownLevel<D>) {
        super();
        this.spawner = spawner;
        this.level = level;
    }

    create() : Entity {
        const door = spawnDoor(this.level.getTileMap());
        const control = door.components.door!;
        const options = this.spawner.options;
        control.togglesWhenUsed = options.togglesWhenUsed;
        control.snaps = options.snaps;
        if (options.pushesCloserOut) control.pushesOutOf(door.geometry);
        control.toggled.on(new DoorSwung<D>(this.spawner, door));
        control.rattled.on(new DoorSays(this.spawner.rattled, door));
        control.knocked.on(new DoorSays(this.spawner.knocked, door));
        this.level.addEntity(door);
        return door;
    }
}

/** Hears a door swing, for its spawner to remember. */
class DoorSwung<D extends ChunkData> extends Listener0 {
    private readonly spawner : DoorSpawner<D>;
    private readonly door : Entity;

    constructor(spawner : DoorSpawner<D>, door : Entity) {
        super();
        this.spawner = spawner;
        this.door = door;
    }

    hear() : void {
        this.spawner.noteSwung(this.door);
    }
}

/** Passes a door's own news (a rattle, a knock) on to its spawner's signal, saying which door. */
class DoorSays extends Listener0 {
    private readonly signal : Signal<Entity>;
    private readonly door : Entity;

    constructor(signal : Signal<Entity>, door : Entity) {
        super();
        this.signal = signal;
        this.door = door;
    }

    hear() : void {
        this.signal.emit(this.door);
    }
}

class HangsDoors<D extends ChunkData> extends Listener<D> {
    private readonly spawner : DoorSpawner<D>;

    constructor(spawner : DoorSpawner<D>) {
        super();
        this.spawner = spawner;
    }

    hear(chunk : D) : void {
        this.spawner.placeDoors(chunk);
    }
}

class TakesDownDoors<D extends ChunkData> extends Listener<D> {
    private readonly spawner : DoorSpawner<D>;

    constructor(spawner : DoorSpawner<D>) {
        super();
        this.spawner = spawner;
    }

    hear(chunk : D) : void {
        this.spawner.removeDoors(chunk);
    }
}
