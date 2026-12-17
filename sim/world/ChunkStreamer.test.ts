import { describe, expect, it } from 'vitest';
import { ChunkStreamer, isInChunk } from './ChunkStreamer';
import { CHUNK_EVENT_STRIDE, ChunkEvent } from '../../contract/world/chunkEvents';
import { type ChunkData } from '../../contract/world/chunk';
import { CHUNK_SIZE, CHUNK_TILES } from '../../contract/world/constants';

/** An empty chunk wherever it's asked for: the streamer only cares where a chunk is, not what's in it. */
function emptyChunk(_seed : number, cx : number, cy : number) : ChunkData {
    const tileCount = CHUNK_TILES * CHUNK_TILES;
    return {
        cx, cy, zone: 0,
        tiles: new Uint8Array(tileCount), wallDirections: new Uint8Array(tileCount), floorRotations: new Uint8Array(tileCount),
        corners: new Float32Array(0), openFloor: new Float32Array(0),
        rooms: new Uint8Array(0), doors: [], key: '', listIndex: -1,
    };
}

describe('ChunkStreamer', () => {
    it('generates only one chunk per update, nearest first', () => {
        const streamer = new ChunkStreamer(9, emptyChunk);
        streamer.update({ x: CHUNK_SIZE / 2, y: CHUNK_SIZE / 2 }, 600, 300);
        expect(streamer.loadedCount).toBe(1);
        expect(streamer.chunkAt(0, 0)).not.toBeNull();
    });

    it('loads every chunk around the focus at once and announces each one', () => {
        const streamer = new ChunkStreamer(9, emptyChunk);
        const loaded : string[] = [];
        streamer.loaded.onClosure((chunk : ChunkData) => loaded.push(chunk.key));
        streamer.loadAround({ x: 0, y: 0 }, 600, 300);
        expect(streamer.loadedCount).toBe(loaded.length);
        expect(streamer.chunkAt(0, 0)).not.toBeNull();
        expect(streamer.chunkAt(-1, -1)).not.toBeNull();
    });

    it('writes down each chunk it loads, in order, for whoever paints them', () => {
        const streamer = new ChunkStreamer(9, emptyChunk);
        streamer.loadAround({ x: 0, y: 0 }, 600, 300);
        const entries = streamer.events.entries;
        expect(entries).toHaveLength(streamer.loadedCount * CHUNK_EVENT_STRIDE);
        const chunks = streamer.chunks();
        for (let i = 0; i < chunks.length; i++) {
            expect(entries.slice(i * CHUNK_EVENT_STRIDE, (i + 1) * CHUNK_EVENT_STRIDE)).toEqual([ChunkEvent.LOADED, chunks[i].cx, chunks[i].cy]);
        }
    });

    it('unloads chunks far from the focus', () => {
        const streamer = new ChunkStreamer(9, emptyChunk);
        const unloaded : ChunkData[] = [];
        streamer.unloaded.onClosure((chunk : ChunkData) => unloaded.push(chunk));
        streamer.loadAround({ x: 0, y: 0 }, 600, 300);
        const versionBefore = streamer.version;

        streamer.update({ x: CHUNK_SIZE * 50, y: 0 }, 600, 300);
        expect(streamer.chunkAt(0, 0)).toBeNull();
        expect(unloaded.length).toBeGreaterThan(0);
        expect(streamer.version).toBeGreaterThan(versionBefore);
        const chunks = streamer.chunks();
        for (let i = 0; i < chunks.length; i++) {
            expect(chunks[i].listIndex).toBe(i);
        }
    });

    it('drops every chunk when stopped', () => {
        const streamer = new ChunkStreamer(9, emptyChunk);
        streamer.loadAround({ x: 0, y: 0 }, 600, 300);
        streamer.stop();
        expect(streamer.loadedCount).toBe(0);
        expect(streamer.chunkAt(0, 0)).toBeNull();
    });

    it('writes down each chunk it unloads, and each loaded chunk said to have changed', () => {
        const streamer = new ChunkStreamer(9, emptyChunk);
        streamer.loadAround({ x: 0, y: 0 }, 600, 300);
        streamer.events.clear();
        streamer.changed(0, 0);
        streamer.changed(500, 500);
        expect(streamer.events.entries).toEqual([ChunkEvent.CHANGED, 0, 0]);

        streamer.events.clear();
        streamer.update({ x: CHUNK_SIZE * 50, y: 0 }, 600, 300);
        const entries = streamer.events.entries;
        const unloads = entries.filter((_, i) => i % CHUNK_EVENT_STRIDE === 0 && entries[i] === ChunkEvent.UNLOADED).length;
        expect(unloads).toBeGreaterThan(0);
        expect(entries.slice(0, CHUNK_EVENT_STRIDE)[0]).toBe(ChunkEvent.UNLOADED);
    });

    it('forgets what it wrote down when stopped', () => {
        const streamer = new ChunkStreamer(9, emptyChunk);
        streamer.loadAround({ x: 0, y: 0 }, 600, 300);
        streamer.stop();
        expect(streamer.events.entries).toHaveLength(0);
    });

    it('knows which chunk a world position falls in', () => {
        const chunk = emptyChunk(1, 2, -1);
        expect(isInChunk(chunk, { x: CHUNK_SIZE * 2 + 1, y: -1 })).toBe(true);
        expect(isInChunk(chunk, { x: CHUNK_SIZE * 3, y: -1 })).toBe(false);
    });

    describe('making chunks ahead', () => {
        /** A streamer whose chunks are counted as they're made, walked right a little each update. */
        function walkingRight() {
            const made : string[] = [];
            const streamer = new ChunkStreamer(9, (seed, cx, cy) => {
                made.push(`${cx},${cy}`);
                return emptyChunk(seed, cx, cy);
            });
            const loaded : ChunkData[] = [];
            streamer.loaded.onClosure((chunk : ChunkData) => loaded.push(chunk));
            const focus = { x: CHUNK_SIZE / 2, y: CHUNK_SIZE / 2 };
            streamer.loadAround(focus, 600, 300);
            const walk = (steps : number, ahead : boolean) => {
                for (let i = 0; i < steps; i++) {
                    focus.x += CHUNK_SIZE / 20;
                    streamer.update(focus, 600, 300);
                    if (ahead) streamer.prepareAhead();
                }
            };
            return { streamer, made, loaded, walk };
        }

        it('loads the very chunks, in the very order, as without, each made only once', () => {
            const without = walkingRight();
            without.walk(200, false);
            const withAhead = walkingRight();
            withAhead.walk(200, true);
            expect(withAhead.loaded.map((chunk) => chunk.key)).toEqual(without.loaded.map((chunk) => chunk.key));
            const loadedKeys = withAhead.loaded.map((chunk) => `${chunk.cx},${chunk.cy}`);
            // Every chunk loaded was made once, and most of them ahead of the step that loaded them.
            for (const key of loadedKeys) expect(withAhead.made.filter((made) => made === key)).toHaveLength(1);
            expect(withAhead.streamer.ahead.count).toBeGreaterThan(0);
        });

        it('makes the chunks she is heading for first, past the edge of what is loaded', () => {
            const { streamer, walk } = walkingRight();
            walk(40, false);
            const next = streamer.nextAhead(1, 2, true)[0];
            const loaded = streamer.chunks();
            expect(loaded.some((chunk) => chunk.cx === next.cx && chunk.cy === next.cy)).toBe(false);
            expect(next.cx).toBeGreaterThan(Math.max(...loaded.map((chunk) => chunk.cx)) - 1);
        });

        it('lets go of the chunks made ahead once she is well away from them, and of all of them when stopped', () => {
            const { streamer, walk } = walkingRight();
            for (let i = 0; i < 30; i++) streamer.prepareAhead();
            const kept = streamer.ahead.count;
            expect(kept).toBeGreaterThan(0);
            walk(400, false);
            expect(streamer.ahead.count).toBeLessThan(kept);
            for (let i = 0; i < 5; i++) streamer.prepareAhead();
            streamer.stop();
            expect(streamer.ahead.count).toBe(0);
            expect(streamer.prepareAhead()).toBe(false);
        });
    });
});
