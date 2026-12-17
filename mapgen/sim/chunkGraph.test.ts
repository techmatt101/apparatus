import { describe, expect, it } from 'vitest';
import { createRandom } from '../../contract/math/random';
import { ChunkDirection, edgeKey, HORIZONTAL_EDGE, placements, randomChunkIn, sharedEdge, spanningTree, VERTICAL_EDGE, type ChunkRect } from './chunkGraph';

/** Every chunk of a rect reached from its top left across these edges. */
function reached(rect : ChunkRect, edges : ReadonlySet<string>) {
    const seen = new Set([`${rect.x},${rect.y}`]);
    const queue = [{ cx: rect.x, cy: rect.y }];
    for (let head = 0; head < queue.length; head++) {
        const { cx, cy } = queue[head];
        const ways = [
            [edgeKey(VERTICAL_EDGE, cx + 1, cy), cx + 1, cy], [edgeKey(VERTICAL_EDGE, cx, cy), cx - 1, cy],
            [edgeKey(HORIZONTAL_EDGE, cx, cy + 1), cx, cy + 1], [edgeKey(HORIZONTAL_EDGE, cx, cy), cx, cy - 1],
        ] as const;
        for (const [key, nx, ny] of ways) {
            if (!edges.has(key) || seen.has(`${nx},${ny}`)) continue;
            seen.add(`${nx},${ny}`);
            queue.push({ cx: nx, cy: ny });
        }
    }
    return seen;
}

describe('the chunk graph', () => {
    const rect = { x: -2, y: 1, width: 5, height: 4 };

    it('grows a spanning tree that joins every chunk of a rect, one edge fewer than chunks', () => {
        for (const isBranchy of [false, true]) {
            for (let seed = 1; seed <= 20; seed++) {
                const edges = new Set<string>();
                spanningTree(rect, createRandom(seed), edges, isBranchy);
                expect(edges.size).toBe(rect.width * rect.height - 1);
                expect(reached(rect, edges).size).toBe(rect.width * rect.height);
            }
        }
    });

    it('leaves out the chunks it is told to', () => {
        const isLeftOut = (cx : number, cy : number) => cx === rect.x && cy === rect.y + 3;
        const edges = new Set<string>();
        spanningTree(rect, createRandom(4), edges, true, { allows: (cx, cy) => !isLeftOut(cx, cy) });
        expect(edges.size).toBe(rect.width * rect.height - 2);
        expect([...edges].some((key) => key === edgeKey(HORIZONTAL_EDGE, rect.x, rect.y + 3) || key === edgeKey(VERTICAL_EDGE, rect.x + 1, rect.y + 3))).toBe(false);
    });

    it('butts new rects up against another, sharing at least two chunks of edge', () => {
        for (const direction of [ChunkDirection.RIGHT, ChunkDirection.LEFT, ChunkDirection.DOWN, ChunkDirection.UP]) {
            const placed = placements(rect, 3, 3, direction, createRandom(9));
            expect(placed.length).toBeGreaterThan(0);
            for (const other of placed) expect(sharedEdge(rect, other)).toBeGreaterThanOrEqual(2);
        }
    });

    it('rolls a chunk of a rect that is allowed, or falls back on its bottom right one', () => {
        const chunk = randomChunkIn(rect, createRandom(3), { allows: (cx) => cx === 0 });
        expect(chunk.cx).toBe(0);
        expect(randomChunkIn(rect, createRandom(3), { allows: () => false })).toEqual({ cx: 2, cy: 4 });
    });
});
