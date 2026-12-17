import { describe, expect, it } from 'vitest';
import { PackedSpot, ShelfPacker } from './ShelfPacker';

/** Where each box goes, as [page, x, y], or null where it can't. */
function placed(packer : ShelfPacker, boxes : [number, number][]) : ([number, number, number] | null)[] {
    return boxes.map(([width, height]) => {
        const spot = new PackedSpot();
        return packer.place(width, height, spot) ? [spot.page, spot.x, spot.y] : null;
    });
}

/** Whether any two boxes on the same page overlap. */
function overlaps(boxes : [number, number][], spots : ([number, number, number] | null)[]) : boolean {
    for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
            const a = spots[i], b = spots[j];
            if (a === null || b === null || a[0] !== b[0]) continue;
            if (a[1] < b[1] + boxes[j][0] && b[1] < a[1] + boxes[i][0] && a[2] < b[2] + boxes[j][1] && b[2] < a[2] + boxes[i][1]) return true;
        }
    }
    return false;
}

describe('the shelf packer', () => {
    it('fills a shelf from the left, then starts a new one under it', () => {
        const packer = new ShelfPacker(100);
        expect(placed(packer, [[40, 30], [40, 30], [40, 30], [10, 25]])).toEqual([[0, 0, 0], [0, 40, 0], [0, 0, 30], [0, 80, 0]]);
        expect(packer.pages).toBe(1);
    });

    it('puts a box on the shortest shelf tall enough, not on one far too tall for it', () => {
        const packer = new ShelfPacker(100);
        expect(placed(packer, [[10, 50], [10, 20], [10, 18], [10, 45]])).toEqual([[0, 0, 0], [0, 0, 50], [0, 10, 50], [0, 10, 0]]);
    });

    it('starts a new page when the last is full, and refuses what could never fit one', () => {
        const packer = new ShelfPacker(64);
        expect(placed(packer, [[64, 40], [64, 40], [10, 10], [65, 1], [0, 4]])).toEqual([[0, 0, 0], [1, 0, 0], [0, 0, 40], null, null]);
        expect(packer.pages).toBe(2);
    });

    it('never overlaps two boxes, however many come', () => {
        const packer = new ShelfPacker(256);
        let seed = 7;
        const roll = (most : number) => {
            seed = (seed * 1103515245 + 12345) % 2147483648;
            return 1 + seed % most;
        };
        const boxes : [number, number][] = Array.from({ length: 600 }, () => [roll(90), roll(90)]);
        const spots = placed(packer, boxes);
        expect(spots.every((spot) => spot !== null)).toBe(true);
        expect(overlaps(boxes, spots)).toBe(false);
        expect(spots.every((spot, i) => spot![1] + boxes[i][0] <= 256 && spot![2] + boxes[i][1] <= 256)).toBe(true);
    });

    it('adds no page when told not to, and looks only at the pages it may use', () => {
        const packer = new ShelfPacker(64);
        const spot = new PackedSpot();
        expect(packer.place(64, 40, spot)).toBe(true);
        expect(packer.place(64, 40, spot, false)).toBe(false);
        expect(packer.pages).toBe(1);
        expect(packer.place(64, 64, spot)).toBe(true);
        expect(spot.page).toBe(1);
        // Room on page 0 (a shelf 24 high under its first), but only page 1 may be used: it has none, and none may be added.
        expect(packer.place(10, 10, spot, false, [false, true])).toBe(false);
        expect(packer.place(10, 10, spot, false, [true, false])).toBe(true);
        expect([spot.page, spot.y]).toEqual([0, 40]);
        // A page added is always usable.
        expect(packer.place(64, 64, spot, true, [false, false])).toBe(true);
        expect(spot.page).toBe(2);
    });

    it('empties one page for new boxes, leaving the others as they were', () => {
        const packer = new ShelfPacker(64);
        expect(placed(packer, [[64, 64], [64, 32], [32, 32]])).toEqual([[0, 0, 0], [1, 0, 0], [1, 0, 32]]);
        packer.emptyPage(0);
        expect(packer.pages).toBe(2);
        // Page 1's second shelf still has room to its right; then page 0 from its top; then both are full.
        expect(placed(packer, [[32, 32], [64, 64]])).toEqual([[1, 32, 32], [0, 0, 0]]);
        expect(packer.place(10, 10, new PackedSpot(), false)).toBe(false);
        expect(packer.pages).toBe(2);
    });

    it('starts empty again after reset', () => {
        const packer = new ShelfPacker(100);
        placed(packer, [[100, 100], [100, 100]]);
        packer.reset();
        expect(packer.pages).toBe(0);
        expect(placed(packer, [[5, 5]])).toEqual([[0, 0, 0]]);
    });
});
