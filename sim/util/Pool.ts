/** Something a Pool hands out and takes back. */
export abstract class Poolable {
    available : boolean = false;
    /** When it was last handed back, in order of every release (see `markReleased`); 0 if never. */
    releasedAt : number = 0;

    abstract reset() : void;
}

/** Builds a new object for a Pool when it has none spare. Extend it with a small named class that holds what it needs. */
export abstract class PoolFactory<T extends Poolable> {
    abstract create() : T;
}

let releases : number = 0;

/** Hands an object back to its pool, remembering when, for a pool that gives out the last one back first. */
export function markReleased(obj : Poolable) : void {
    obj.available = true;
    obj.releasedAt = ++releases;
}

export class Pool<T extends Poolable> {
    private readonly factory : PoolFactory<T>;
    private objects : T[] = [];
    private available : T[] = [];
    private nextAvailableId : i32 = 0;
    private readonly lastReleasedFirst : boolean;

    /**
     * `lastReleasedFirst` hands out the object released last, as a stack of spares would, instead of the latest
     * one built. It needs objects released with `markReleased` (as `Entity.release` is).
     */
    constructor(factory : PoolFactory<T>, prepopulate : number = 0, lastReleasedFirst : boolean = false) {
        this.factory = factory;
        this.lastReleasedFirst = lastReleasedFirst;
        for (let i = 0; i < prepopulate; i++) this.buildNew().available = true;
        this.updateAvailability();
    }

    getSize() : number {
        return this.objects.length;
    }

    acquire() : T {
        let obj : T;
        if (this.lastReleasedFirst) {
            const last = this.lastReleased();
            obj = last !== null ? last : this.buildNew();
        } else {
            if (this.nextAvailableId === -1) this.updateAvailability();
            if (this.nextAvailableId === -1) {
                obj = this.buildNew();
            } else {
                obj = this.available[this.nextAvailableId];
                this.nextAvailableId--;
            }
        }
        obj.reset();
        obj.available = false;
        return obj;
    }

    private lastReleased() : T | null {
        const objects = this.objects;
        let last : T | null = null;
        for (let i = 0; i < objects.length; i++) {
            const obj = objects[i];
            if (!obj.available) continue;
            if (last === null || obj.releasedAt > last.releasedAt) last = obj;
        }
        return last;
    }

    private buildNew() : T {
        const obj = this.factory.create();
        this.objects.push(obj);
        return obj;
    }

    private updateAvailability() : void {
        const objects = this.objects;
        const available = this.available;
        available.length = 0;
        for (let i = 0; i < objects.length; i++) {
            if (objects[i].available) available.push(objects[i]);
        }
        this.nextAvailableId = available.length - 1;
    }
}
