import { describe, expect, it } from 'vitest';
import { PolygonFill, SEEN } from './PolygonFill';
import { pointsOf } from './testing/maskFixtures';

const SIZE = 10;

/** How many pixels are exactly SEEN. */
function seenPixels(mask : Uint8Array) : number {
    return mask.filter((pixel) => pixel === SEEN).length;
}

function rectangle(left : number, top : number, right : number, bottom : number) : Float32Array {
    return pointsOf([left, top, right, top, right, bottom, left, bottom]);
}

function emptyMask() : Uint8Array {
    return new Uint8Array(SIZE * SIZE);
}

function fill(mask : Uint8Array, points : Float32Array, left : number, top : number, pixelSize : number) {
    new PolygonFill().fill(mask, SIZE, points, points.length, left, top, pixelSize);
}

describe('PolygonFill', () => {
    it('marks every pixel whose centre the polygon covers', () => {
        const mask = emptyMask();
        fill(mask, rectangle(2, 2, 5, 5), 0, 0, 1);
        expect(seenPixels(mask)).toBe(9);
        expect(mask[2 + 2 * SIZE]).toBe(SEEN);
        expect(mask[4 + 4 * SIZE]).toBe(SEEN);
        expect(mask[5 + 5 * SIZE]).toBe(0);
    });

    it('follows sloped edges', () => {
        const mask = emptyMask();
        fill(mask, pointsOf([0, 0, 10, 0, 0, 10]), 0, 0, 1);
        expect(seenPixels(mask)).toBe(45);
        expect(mask[8]).toBe(SEEN);
        expect(mask[9]).toBe(0);
    });

    it('clips the polygon to the mask', () => {
        const mask = emptyMask();
        const filler = new PolygonFill();
        const corner = rectangle(-50, -50, 3, 3), whole = rectangle(-50, -50, 50, 50);
        filler.fill(mask, SIZE, corner, corner.length, 0, 0, 1);
        expect(seenPixels(mask)).toBe(9);
        filler.fill(mask, SIZE, whole, whole.length, 0, 0, 1);
        expect(seenPixels(mask)).toBe(SIZE * SIZE);
    });

    it('maps world space onto the mask through its origin and pixel size', () => {
        const mask = emptyMask();
        fill(mask, rectangle(700, 350, 714, 364), 700, 300, 7);
        expect(seenPixels(mask)).toBe(4);
        expect(mask[0 + 7 * SIZE]).toBe(SEEN);
        expect(mask[1 + 8 * SIZE]).toBe(SEEN);
    });

    it('ignores polygons with fewer than three points', () => {
        const mask = emptyMask();
        fill(mask, pointsOf([0, 0, 10, 10]), 0, 0, 1);
        expect(seenPixels(mask)).toBe(0);
    });
});
