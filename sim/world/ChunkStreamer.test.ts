import { describe, expect, it } from 'vitest';
import { ChunkMaker, ChunkStreamer, ChunkStreamerOptions, isInChunk } from './ChunkStreamer';
import { CHUNK_EVENT_STRIDE, ChunkEvent } from '../../contract/world/chunkEvents';
import { type ChunkData } from '../../contract/world/chunk';
import { CHUNK_SIZE, CHUNK_TILES, chunkId } from '../../contract/world/constants';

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

    it('loads as many chunks an update as it is told and announces each, the nearest first', () => {
        const options = new ChunkStreamerOptions<ChunkData>();
        options.loadsPerUpdate = 6;
        const streamer = new ChunkStreamer(9, emptyChunk, options);
        const loaded : ChunkData[] = [];
        streamer.loaded.onClosure((chunk : ChunkData) => loaded.push(chunk));
        streamer.update({ x: CHUNK_SIZE / 2, y: CHUNK_SIZE / 2 }, 600, 300);
        expect(loaded).toHaveLength(6);
        expect(streamer.loadedCount).toBe(6);
        expect([loaded[0].cx, loaded[0].cy]).toEqual([0, 0]);
    });

    it('loads nothing more, and keeps its version, on an update at the focus it has loaded all around', () => {
        const streamer = new ChunkStreamer(9, emptyChunk);
        const loaded : string[] = [];
        streamer.loaded.onClosure((chunk : ChunkData) => loaded.push(chunk.key));
        streamer.loadAround({ x: 0, y: 0 }, 600, 300);
        expect(streamer.loadedCount).toBe(loaded.length);
        const versionBefore = streamer.version;
        streamer.update({ x: 0, y: 0 }, 600, 300);
        expect(streamer.version).toBe(versionBefore);
        expect(loaded).toHaveLength(streamer.loadedCount);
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

    describe('as a game says to stream', () => {
        /** Makes empty chunks, keeping those handed back to make again. */
        class Pooled extends ChunkMaker<ChunkData> {
            spare : ChunkData[] = [];
            made = 0;
            reused = 0;

            make(seed : number, cx : number, cy : number) : ChunkData {
                this.made++;
                const chunk = this.spare.pop();
                if (chunk === undefined) return emptyChunk(seed, cx, cy);
                this.reused++;
                chunk.cx = cx;
                chunk.cy = cy;
                return chunk;
            }

            recycle(chunk : ChunkData) {
                this.spare.push(chunk);
            }
        }

        it('loads as many chunks an update as it is told, nearest first, the same chunks one at a time would load', () => {
            const options = new ChunkStreamerOptions<ChunkData>();
            options.loadsPerUpdate = 6;
            const six = new ChunkStreamer(9, emptyChunk, options), one = new ChunkStreamer(9, emptyChunk);
            six.update({ x: CHUNK_SIZE / 2, y: CHUNK_SIZE / 2 }, 600, 300);
            for (let i = 0; i < 6; i++) one.update({ x: CHUNK_SIZE / 2, y: CHUNK_SIZE / 2 }, 600, 300);
            expect(six.loadedCount).toBe(6);
            expect(six.chunks().map((chunk) => chunk.key)).toEqual(one.chunks().map((chunk) => chunk.key));
        });

        it('loads every chunk wanted at its first update when told to, then as many as ever', () => {
            const options = new ChunkStreamerOptions<ChunkData>();
            options.loadsAllAtFirstUpdate = true;
            const streamer = new ChunkStreamer(9, emptyChunk, options), around = new ChunkStreamer(9, emptyChunk);
            streamer.update({ x: 0, y: 0 }, 600, 300);
            around.loadAround({ x: 0, y: 0 }, 600, 300);
            expect(streamer.loadedCount).toBe(around.loadedCount);
            const before = streamer.loadedCount;
            streamer.update({ x: CHUNK_SIZE * 3, y: 0 }, 600, 300);
            expect(streamer.loadedCount).toBeLessThanOrEqual(before);
        });

        it('makes its chunks with the maker it is given, handing each back once it has unloaded and been heard going', () => {
            const options = new ChunkStreamerOptions<ChunkData>(), maker = new Pooled();
            options.maker = maker;
            const streamer = new ChunkStreamer(9, emptyChunk, options);
            const heard : string[] = [];
            streamer.unloaded.onClosure((chunk) => heard.push(`${chunk.key} spare ${maker.spare.includes(chunk)}`));
            streamer.loadAround({ x: 0, y: 0 }, 600, 300);
            const first = streamer.loadedCount;
            streamer.loadAround({ x: CHUNK_SIZE * 20, y: 0 }, 600, 300);
            expect(heard).toHaveLength(first);
            expect(heard[0]).toMatch(/spare false$/);
            expect(maker.reused).toBe(Math.min(first, streamer.loadedCount));
            expect(streamer.chunkAt(20, 0)!.key).toBe('20,0');
        });

        it('keys each chunk by a number of its own, round the origin both ways', () => {
            const ids = new Set<number>();
            for (let cx = -3; cx <= 3; cx++) for (let cy = -3; cy <= 3; cy++) ids.add(chunkId(cx, cy));
            expect(ids.size).toBe(49);
            expect(chunkId(-32768, 32767)).not.toBe(chunkId(32767, -32768));
        });
    });
});
