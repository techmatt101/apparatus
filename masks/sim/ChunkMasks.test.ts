import { describe, expect, it } from 'vitest';
import { ChunkMask, ChunkMasks } from './ChunkMasks';
import { SEEN } from './PolygonFill';
import { chunksAround, pointsOf, seenPixels } from './testing/maskFixtures';
import { Camera } from '../../sim/view/Camera';
import { Vector } from '../../sim/geometry/Vector';
import { CHUNK_SIZE, chunkId } from '../../contract/world/constants';

const SCREEN_CENTRE = new Vector(600, 300);

function cameraOn(x : number, y : number) : Camera {
    const camera = new Camera(SCREEN_CENTRE);
    camera.setTarget(new Vector(x, y));
    camera.jumpToTarget();
    return camera;
}

function inView(masks : ChunkMasks, camera = cameraOn(0, 0)) : ChunkMask[] {
    return masks.inView(camera, []);
}

function reveal(masks : ChunkMasks, values : number[]) {
    const points = pointsOf(values);
    masks.reveal(points, points.length);
}

const ACROSS_FIRST_TWO_CHUNKS = [600, 100, 800, 100, 700, 300];
const INSIDE_FIRST_CHUNK = [100, 100, 200, 100, 150, 200];

describe('ChunkMasks', () => {
    it('remembers what was seen in each loaded chunk the view overlaps, at low resolution', () => {
        const masks = new ChunkMasks(chunksAround(1));
        reveal(masks, ACROSS_FIRST_TWO_CHUNKS);
        const remembered = inView(masks, cameraOn(CHUNK_SIZE, CHUNK_SIZE / 2));
        expect(remembered.map((mask) => chunkId(mask.cx, mask.cy)).sort()).toEqual([chunkId(0, 0), chunkId(1, 0)].sort());
        for (const mask of remembered) expect(seenPixels(mask.pixels)).toBeGreaterThan(0);
        const second = remembered.find((mask) => mask.cx === 1 && mask.cy === 0)!;
        expect(second).toBeDefined();
        expect(second.left).toBe(CHUNK_SIZE);
        expect(second.top).toBe(0);
        expect(second.version).toBe(1);
    });

    it('marks the pixels under the polygon', () => {
        const masks = new ChunkMasks(chunksAround(1));
        const pixel = Math.fround(CHUNK_SIZE / masks.size);
        reveal(masks, [0, 0, pixel * 3, 0, pixel * 3, pixel * 2, 0, pixel * 2]);
        const mask = inView(masks)[0].pixels;
        expect(seenPixels(mask)).toBe(6);
        expect(mask[2 + masks.size]).toBe(SEEN);
    });

    it('keeps adding to a chunk mask as the view moves around inside it', () => {
        const masks = new ChunkMasks(chunksAround(1));
        reveal(masks, INSIDE_FIRST_CHUNK);
        const first = inView(masks)[0];
        const seenAfterFirst = seenPixels(first.pixels);
        reveal(masks, [300, 300, 400, 300, 350, 400]);
        const second = inView(masks)[0];
        expect(second).toBe(first);
        expect(second.version).toBe(2);
        expect(seenPixels(second.pixels)).toBeGreaterThan(seenAfterFirst);
        expect(masks.count).toBe(1);
    });

    it('ignores chunks that are not loaded', () => {
        const masks = new ChunkMasks(chunksAround(1));
        reveal(masks, [5000, 5000, 5100, 5000, 5050, 5100]);
        expect(masks.count).toBe(0);
    });

    it('lists only remembered chunks near the camera', () => {
        const masks = new ChunkMasks(chunksAround(1));
        reveal(masks, INSIDE_FIRST_CHUNK);
        expect(inView(masks)).toHaveLength(1);
        expect(inView(masks, cameraOn(10000, 0))).toHaveLength(0);
    });

    it('keeps what was seen while a chunk is unloaded, and restores it when it streams back', () => {
        const chunks = chunksAround(1);
        const masks = new ChunkMasks(chunks);
        reveal(masks, INSIDE_FIRST_CHUNK);
        const seen = inView(masks)[0];

        const chunk = chunks.chunkAt(0, 0)!;
        chunks.unload(0, 0);
        expect(masks.count).toBe(1);
        expect(inView(masks)).toHaveLength(0);
        expect(masks.maskAt(0, 0)).toBe(seen);

        chunks.load(chunk);
        const restored = inView(masks);
        expect(restored).toHaveLength(1);
        expect(restored[0]).toBe(seen);
        expect(masks.count).toBe(1);
    });

    it('keeps no mask for chunks that were never seen', () => {
        const chunks = chunksAround(1);
        const masks = new ChunkMasks(chunks);
        chunks.unload(1, 1);
        chunks.load(chunks.chunkAt(0, 0)!);
        expect(masks.count).toBe(0);
    });

    it('fills the list it is given, allocating none once it has held as many', () => {
        const masks = new ChunkMasks(chunksAround(1));
        reveal(masks, ACROSS_FIRST_TWO_CHUNKS);
        const out : ChunkMask[] = [];
        const camera = cameraOn(CHUNK_SIZE, CHUNK_SIZE / 2);
        expect(masks.inView(camera, out)).toBe(out);
        expect(out).toHaveLength(2);
        masks.inView(camera, out);
        expect(out).toHaveLength(2);
        expect(out.map((mask) => mask.id).sort()).toEqual([1, 2]);
    });
});
