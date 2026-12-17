/**
 * A stand-in for the browser's Cache Storage, in memory: just what the paint worker's store uses (opening, listing and
 * deleting caches; matching, putting and listing a cache's entries by address). `failing` makes every call throw, as a
 * browser with no room, or in private browsing, may.
 */
class FakeCache {
    readonly entries = new Map<string, ArrayBuffer>();

    constructor(readonly owner : FakeCaches) {}

    async match(request : RequestInfo | URL) : Promise<Response | undefined> {
        this.owner.check();
        const body = this.entries.get(String(request));
        return body === undefined ? undefined : new Response(new Uint8Array(body));
    }

    async put(request : RequestInfo | URL, response : Response) : Promise<void> {
        this.owner.check();
        this.entries.set(String(request), await response.arrayBuffer());
    }

    async keys() : Promise<readonly { url : string }[]> {
        this.owner.check();
        return [...this.entries.keys()].map((url) => ({ url }));
    }
}

export class FakeCaches {
    readonly caches = new Map<string, FakeCache>();
    /** Every call throws while this is set. */
    failing = false;

    check() {
        if (this.failing) throw new Error('The cache is unavailable');
    }

    async open(name : string) : Promise<Cache> {
        this.check();
        let cache = this.caches.get(name);
        if (cache === undefined) this.caches.set(name, cache = new FakeCache(this));
        return cache as unknown as Cache;
    }

    async keys() : Promise<string[]> {
        this.check();
        return [...this.caches.keys()];
    }

    async delete(name : string) : Promise<boolean> {
        this.check();
        return this.caches.delete(name);
    }

    /** As the store takes it. */
    get storage() : CacheStorage {
        return this as unknown as CacheStorage;
    }
}
