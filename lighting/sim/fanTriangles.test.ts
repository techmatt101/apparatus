import { describe, expect, it } from 'vitest';
import { fanFloatCount, fanTriangles } from './fanTriangles';
import { polygonOf } from './testing/lightFixtures';

const FLOATS_PER_VERTEX = 2;
const OFFSET = 2;

const square = polygonOf([-1, -1, 1, -1, 1, 1, -1, 1]);

describe('fanTriangles', () => {
    it('needs one triangle from the origin to every edge of the polygon', () => {
        expect(fanFloatCount(square.floats) / FLOATS_PER_VERTEX).toBe(12);
    });

    it('fans out from the origin, closing the last edge back to the first point', () => {
        const out = new Float32Array(30);
        const end = fanTriangles(0, 0, square.points, square.floats, out, OFFSET);
        expect(end).toBe(26);
        expect(Array.from(out.subarray(OFFSET, end))).toEqual([
            0, 0, -1, -1, 1, -1,
            0, 0, 1, -1, 1, 1,
            0, 0, 1, 1, -1, 1,
            0, 0, -1, 1, -1, -1,
        ]);
    });
});
