import type { SheetPicture } from '../render/SheetPicture';

/**
 * The paint worker's store of painted pictures, kept in the browser's Cache Storage from one visit to the next. Each
 * entry is one answered request: its sheet as a PNG and its pictures' records, found by the request's text. A store
 * is one cache for each art version and sprite resolution (`use`): a new build's art is never answered from an old
 * build's pictures, and a change of graphics reads and writes the store of its own resolution.
 *
 * The store never makes a request fail. Anything that goes wrong (no Cache Storage, a full disk, an entry that can't be
 * read) is warned of once, the store stops being used (`isBroken`), and the worker simply paints. Every method resolves;
 * none throws.
 *
 * An entry's body is the records' length (four bytes, little-endian), the records as JSON, then the PNG. A filled store
 * has a mark saying so (`markComplete`), and each cache a mark of when it was last used, so `tidy` keeps the newest
 * RESOLUTIONS_KEPT of this version and deletes every other version's.
 */


/** The marks a store's cache keeps beside its entries. */
enum Mark {
    /** The store was filled with every picture listed ahead (`markComplete`). */
    COMPLETE = 'complete',
    /** When the cache was last used (`use`), for `tidy`. */
    USED = 'used',
}

/** How many sprite resolutions' stores of one version are kept. */
export const RESOLUTIONS_KEPT = 2;

/** An entry's records: the sheet's size, and where each picture lies on it. */
export interface StoredRecords {
    readonly width : number;
    readonly height : number;
    readonly pictures : SheetPicture[];
}

/** An answer read from the store: the sheet as a picture, and its records. */
export interface StoredSheet extends StoredRecords {
    readonly sheet : ImageBitmap;
}

/** What the store needs of the browser: its Cache Storage, and a way to turn a PNG into a picture; and the game's name for it. */
export interface StorePlace {
    /**
     * What the store's caches are named after (`<name> <version> <resolution>`), and the addresses its entries and marks
     * are kept under (`/<name>/`, `/<name>-mark/`): the game's own. It leaves the program, into the browser's storage,
     * so a game never changes it.
     */
    readonly name : string;
    readonly caches : CacheStorage;
    /** The page's origin, as every entry's address must be a full one. */
    readonly origin : string;
    decode(png : Blob) : Promise<ImageBitmap>;
}

export class PictureStore {
    readonly #place : StorePlace;
    readonly #version : string;
    /** The cache of the resolution in use (`use`), or null before one is (or if it couldn't be opened). */
    #cache : Promise<Cache | null> = Promise.resolve(null);
    #isBroken = false;
    /** Entries read and written since it was made, and the bytes written. */
    reads = 0;
    writes = 0;
    writtenBytes = 0;

    /** A store for the art of this `version` (anything that changes whenever the worker's code does). */
    constructor(place : StorePlace, version : string) {
        this.#place = place;
        this.#version = version;
    }

    /** Whether something went wrong and it is no longer used: every read finds nothing, and nothing is written. */
    get isBroken() : boolean {
        return this.#isBroken;
    }

    /** From now on, reads and writes go to the store of this sprite resolution, marked as used now. */
    use(resolution : number) {
        const name = `${this.#place.name} ${this.#version} ${resolution}`;
        this.#cache = this.#guard(async () => {
            const cache = await this.#place.caches.open(name);
            await cache.put(this.#markUrl(Mark.USED), new Response(String(Date.now())));
            return cache;
        }, null);
    }

    /** The answer to a request (by its text) if it's stored, or null. */
    read(text : string) : Promise<StoredSheet | null> {
        // Taken now, so a read asked before the resolution changes reads the store it was asked of.
        const cache = this.#cache;
        return this.#guard(async () => {
            const open = await cache;
            if (open === null) return null;
            const found = await open.match(this.#entryUrl(text));
            if (found === undefined) return null;
            const bytes = await found.arrayBuffer();
            const length = new DataView(bytes).getUint32(0, true);
            const records = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, length))) as StoredRecords;
            const sheet = await this.#place.decode(new Blob([new Uint8Array(bytes, 4 + length)], { type: 'image/png' }));
            this.reads++;
            return { sheet, width: records.width, height: records.height, pictures: records.pictures };
        }, null);
    }

    /** Keeps a request's answer (by its text): its sheet's PNG, once it's encoded, and its records. Says whether it was kept. */
    write(text : string, png : Promise<Blob>, records : StoredRecords) : Promise<boolean> {
        const cache = this.#cache;
        return this.#guard(async () => {
            const open = await cache;
            if (open === null) return false;
            const head = new TextEncoder().encode(JSON.stringify(records));
            const length = new Uint8Array(4);
            new DataView(length.buffer).setUint32(0, head.length, true);
            const body = new Blob([length, head, await png]);
            await open.put(this.#entryUrl(text), new Response(body));
            this.writes++;
            this.writtenBytes += body.size;
            return true;
        }, false);
    }

    /** Which of these requests (by their text) aren't stored yet, in the order given: all of them if it can't say. */
    missing(texts : readonly string[]) : Promise<string[]> {
        const cache = this.#cache;
        return this.#guard(async () => {
            const open = await cache;
            if (open === null) return [...texts];
            const stored = new Set<string>();
            for (const request of await open.keys()) stored.add(request.url);
            return texts.filter((text) => !stored.has(this.#entryUrl(text)));
        }, [...texts]);
    }

    /** Whether the store in use was filled with everything listed ahead (`markComplete`). */
    isComplete() : Promise<boolean> {
        const cache = this.#cache;
        return this.#guard(async () => {
            const open = await cache;
            return open !== null && (await open.match(this.#markUrl(Mark.COMPLETE))) !== undefined;
        }, false);
    }

    /** Marks the store in use as filled. */
    markComplete() : Promise<boolean> {
        const cache = this.#cache;
        return this.#guard(async () => {
            const open = await cache;
            if (open === null) return false;
            await open.put(this.#markUrl(Mark.COMPLETE), new Response(String(Date.now())));
            return true;
        }, false);
    }

    /** Deletes every other version's stores, and of this version's all but the RESOLUTIONS_KEPT used last. */
    tidy() : Promise<boolean> {
        return this.#guard(async () => {
            const caches = this.#place.caches;
            const ours : { name : string; usedAt : number }[] = [];
            for (const name of await caches.keys()) {
                const parts = name.split(' ');
                if (parts[0] !== this.#place.name) continue;
                if (parts[1] !== this.#version) {
                    await caches.delete(name);
                    continue;
                }
                const used = await (await caches.open(name)).match(this.#markUrl(Mark.USED));
                ours.push({ name, usedAt: used === undefined ? 0 : Number(await used.text()) });
            }
            ours.sort((a, b) => b.usedAt - a.usedAt);
            for (let i = RESOLUTIONS_KEPT; i < ours.length; i++) await caches.delete(ours[i].name);
            return true;
        }, false);
    }

    #entryUrl(text : string) : string {
        return `${this.#place.origin}/${this.#place.name}/${encodeURIComponent(text)}`;
    }

    #markUrl(mark : Mark) : string {
        return `${this.#place.origin}/${this.#place.name}-mark/${mark}`;
    }

    /** Runs `work` unless the store is broken; anything it throws breaks the store (warned of once), and `otherwise` is the answer. */
    async #guard<T>(work : () => Promise<T>, otherwise : T) : Promise<T> {
        if (this.#isBroken) return otherwise;
        try {
            return await work();
        } catch (error) {
            if (!this.#isBroken) {
                this.#isBroken = true;
                console.warn(`The store of painted pictures can't be used, so pictures are painted as they're asked for: ${error instanceof Error ? error.message : String(error)}`);
            }
            return otherwise;
        }
    }
}
