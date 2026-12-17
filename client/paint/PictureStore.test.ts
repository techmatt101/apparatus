import { afterEach, describe, expect, it, vi } from 'vitest';
import { FakeCaches } from '../testing/fakeCaches';
import { PictureStore, RESOLUTIONS_KEPT } from './PictureStore';
import type { SheetPicture } from '../render/SheetPicture';

/** A picture's records, as a sheet carries them. */
const PICTURE : SheetPicture = {
    key: 'dot', width: 4, height: 4, liftY: 1, x: 1, y: 1, pixelWidth: 8, pixelHeight: 8,
    base: { centreX: 0, lift: 1, halfWidth: 3 }, measures: [2, 3], isTransient: false, hasPlane: false,
};
const RECORDS = { width: 10, height: 10, pictures: [PICTURE] };

/** A store over fake caches, whose decoded pictures are the PNGs' text. */
function storeOver(caches : FakeCaches, version = 'paintWorker-abc.js') {
    return new PictureStore({
        name: 'cake-pictures',
        caches: caches.storage,
        origin: 'https://cake.example',
        decode: async (png) => ({ text: await png.text(), close: () => {} }) as unknown as ImageBitmap,
    }, version);
}

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe("the paint worker's store of pictures", () => {
    it('gives back a written answer, its sheet and its records, and nothing for an answer never written', async () => {
        const store = storeOver(new FakeCaches());
        store.use(2);
        expect(await store.read('{"art":"dot"}')).toBeNull();
        expect(await store.write('{"art":"dot"}', Promise.resolve(new Blob(['the png'])), RECORDS)).toBe(true);
        const found = await store.read('{"art":"dot"}');
        expect(found).toMatchObject(RECORDS);
        expect((found!.sheet as unknown as { text : string }).text).toBe('the png');
        expect([store.reads, store.writes]).toEqual([1, 1]);
    });

    it('keeps each resolution apart, and each version', async () => {
        const caches = new FakeCaches();
        const store = storeOver(caches);
        store.use(2);
        await store.write('a', Promise.resolve(new Blob(['at 2'])), RECORDS);
        store.use(3);
        expect(await store.read('a')).toBeNull();
        store.use(2);
        expect(await store.read('a')).not.toBeNull();
        const next = storeOver(caches, 'paintWorker-def.js');
        next.use(2);
        expect(await next.read('a')).toBeNull();
    });

    it('says which requests are missing, and whether it was filled', async () => {
        const store = storeOver(new FakeCaches());
        store.use(2);
        await store.write('b', Promise.resolve(new Blob(['b'])), RECORDS);
        expect(await store.missing(['a', 'b', 'c'])).toEqual(['a', 'c']);
        expect(await store.isComplete()).toBe(false);
        await store.markComplete();
        expect(await store.isComplete()).toBe(true);
    });

    it('tidies away every other version, and keeps only the resolutions used last of its own', async () => {
        vi.useFakeTimers();
        const caches = new FakeCaches();
        const old = storeOver(caches, 'paintWorker-old.js');
        old.use(2);
        await old.write('a', Promise.resolve(new Blob(['a'])), RECORDS);
        const store = storeOver(caches);
        for (const resolution of [1, 2, 3]) {
            vi.advanceTimersByTime(1000);
            store.use(resolution);
            await store.isComplete();
        }
        expect(await store.tidy()).toBe(true);
        expect([...caches.caches.keys()].sort()).toEqual(['cake-pictures paintWorker-abc.js 2', 'cake-pictures paintWorker-abc.js 3']);
        expect(RESOLUTIONS_KEPT).toBe(2);
    });

    it('never throws: a store that fails finds nothing, keeps nothing, says so once and is no longer used', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const caches = new FakeCaches();
        const store = storeOver(caches);
        store.use(2);
        await store.write('a', Promise.resolve(new Blob(['a'])), RECORDS);
        caches.failing = true;
        expect(await store.read('a')).toBeNull();
        expect(store.isBroken).toBe(true);
        caches.failing = false;
        expect(await store.read('a')).toBeNull();
        expect(await store.write('b', Promise.resolve(new Blob(['b'])), RECORDS)).toBe(false);
        expect(await store.missing(['a', 'b'])).toEqual(['a', 'b']);
        expect(warn).toHaveBeenCalledTimes(1);
    });
});
