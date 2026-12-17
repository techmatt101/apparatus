import { describe, expect, it } from 'vitest';
import { FLOATS_PER_CASTER_SHADOW, casterShadow } from './casterShadow';

const LIGHT_RADIUS = 500;
const OFFSET = 2;

const out = new Float32Array(FLOATS_PER_CASTER_SHADOW + 4);
let end = 0;

function shadowFrom(lightX : number, lightY : number, x : number, y : number, radius = 20) {
    out.fill(-1);
    end = casterShadow(lightX, lightY, LIGHT_RADIUS, x, y, radius, out, OFFSET);
}

function cross(ax : number, ay : number, bx : number, by : number, px : number, py : number) : number {
    return (bx - ax) * (py - ay) - (by - ay) * (px - ax);
}

function isShadowed(x : number, y : number) : boolean {
    for (let i = OFFSET; i < end; i += 6) {
        const ab = cross(out[i], out[i + 1], out[i + 2], out[i + 3], x, y);
        const bc = cross(out[i + 2], out[i + 3], out[i + 4], out[i + 5], x, y);
        const ca = cross(out[i + 4], out[i + 5], out[i], out[i + 1], x, y);
        const hasNegative = ab < 0 || bc < 0 || ca < 0, hasPositive = ab > 0 || bc > 0 || ca > 0;
        if (!(hasNegative && hasPositive)) return true;
    }
    return false;
}

describe('casterShadow', () => {
    it('writes a fixed run of triangles after the given offset, leaving the rest alone', () => {
        shadowFrom(0, 0, 100, 0);
        expect(end).toBe(OFFSET + FLOATS_PER_CASTER_SHADOW);
        expect(out[0]).toBe(-1);
        expect(out[end]).toBe(-1);
    });

    it('darkens the floor straight behind the body, out to the edge of the light', () => {
        shadowFrom(0, 0, 100, 0);
        expect(isShadowed(140, 0)).toBe(true);
        expect(isShadowed(300, 10)).toBe(true);
        expect(isShadowed(LIGHT_RADIUS - 1, 0)).toBe(true);
    });

    it('widens with distance between the tangent lines, and stays out of them', () => {
        shadowFrom(0, 0, 100, 0);
        expect(isShadowed(400, 70)).toBe(true);
        expect(isShadowed(400, 95)).toBe(false);
        expect(isShadowed(140, 30)).toBe(false);
    });

    it('never covers the body itself, so the caster stays lit', () => {
        shadowFrom(0, 0, 100, 0);
        expect(isShadowed(100, 0)).toBe(false);
        expect(isShadowed(115, 0)).toBe(false);
        expect(isShadowed(100, 15)).toBe(false);
    });

    it('casts nothing towards the light', () => {
        shadowFrom(0, 0, 100, 0);
        expect(isShadowed(50, 0)).toBe(false);
        expect(isShadowed(-100, 0)).toBe(false);
    });

    it('points away from the light whichever side it is on', () => {
        shadowFrom(200, 300, 200, 200);
        expect(isShadowed(200, 100)).toBe(true);
        expect(isShadowed(200, 250)).toBe(false);
    });

    it('casts nothing for a light inside the body, like a light carried by the caster itself', () => {
        shadowFrom(100, 0, 100, 0);
        expect(end).toBe(OFFSET);
        shadowFrom(110, 5, 100, 0);
        expect(end).toBe(OFFSET);
    });

    it('casts nothing for a body beyond the light\'s reach', () => {
        shadowFrom(0, 0, LIGHT_RADIUS + 30, 0);
        expect(end).toBe(OFFSET);
    });

    it('keeps shadows from a light hugging the body to a bounded length', () => {
        shadowFrom(0, 0, 20.5, 0);
        for (let i = OFFSET; i < end; i += 2) {
            expect(Math.hypot(out[i], out[i + 1])).toBeLessThanOrEqual(LIGHT_RADIUS * 4 + 1);
        }
    });
});
