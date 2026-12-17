import { describe, expect, it } from 'vitest';
import { clamp01, easeOutCubic, easeOutQuad, lerp, smoothstep, through } from './easing';

/** Inside, at the ends, just past them, far past them, and the awkward ones. */
const VALUES = [-Infinity, -1e9, -2, -1, -0.5, -1e-12, -0, 0, 1e-12, 0.1, 0.25, 1 / 3, 0.5, 0.7, 0.9, 1 - 1e-12, 1, 1 + 1e-12, 1.5, 2, 1e9, Infinity, Number.NaN];

describe('clamp01', () => {
    it('holds a value to 0..1', () => {
        expect(clamp01(-3)).toBe(0);
        expect(clamp01(0.4)).toBe(0.4);
        expect(clamp01(7)).toBe(1);
        expect(clamp01(Number.NaN)).toBeNaN();
        expect(Object.is(clamp01(-0), 0)).toBe(true);
    });

    it('is every other spelling of the clamp in use, to the bit', () => {
        for (const value of VALUES) {
            const clamped = clamp01(value);
            expect(Object.is(clamped, Math.max(0, Math.min(1, value)))).toBe(true);
            expect(Object.is(clamped, Math.max(Math.min(value, 1), 0))).toBe(true);
            expect(Object.is(clamped, Math.max(0, Math.min(value, 1)))).toBe(true);
        }
    });

    it('changes nothing done twice, so a clamp of a share already clamped can go', () => {
        for (const value of VALUES) expect(Object.is(clamp01(clamp01(value)), clamp01(value))).toBe(true);
    });
});

describe('lerp', () => {
    it('runs from one to the other, and on past them', () => {
        expect(lerp(10, 20, 0)).toBe(10);
        expect(lerp(10, 20, 0.25)).toBe(12.5);
        expect(lerp(10, 20, 1)).toBe(20);
        expect(lerp(10, 20, 1.5)).toBe(25);
        expect(lerp(10, 20, -1)).toBe(0);
    });

    it('is from + (to - from) * t, to the bit', () => {
        for (const t of VALUES) expect(Object.is(lerp(-3.7, 12.1, t), -3.7 + (12.1 - -3.7) * t)).toBe(true);
    });
});

describe('through', () => {
    it('is how far a time is through a span, held to 0..1', () => {
        expect(through(5, 10, 20)).toBe(0);
        expect(through(12.5, 10, 20)).toBe(0.25);
        expect(through(25, 10, 20)).toBe(1);
    });

    it('runs backwards for a span that does', () => {
        expect(through(17.5, 20, 10)).toBe(0.25);
    });
});

describe('the curves', () => {
    it('start at 0 and end at 1', () => {
        for (const curve of [easeOutQuad, easeOutCubic, smoothstep]) {
            expect(curve(0)).toBe(0);
            expect(curve(1)).toBe(1);
        }
    });

    it('ease out ahead of a straight line, the cubic further', () => {
        expect(easeOutQuad(0.5)).toBe(0.75);
        expect(easeOutCubic(0.5)).toBe(0.875);
    });

    it('smoothstep is halfway at halfway and slow at both ends', () => {
        expect(smoothstep(0.5)).toBe(0.5);
        expect(smoothstep(0.1)).toBeLessThan(0.1);
        expect(smoothstep(0.9)).toBeGreaterThan(0.9);
    });

    it('are the sums they replace, operation for operation, unclamped', () => {
        for (const p of VALUES) {
            expect(Object.is(easeOutQuad(p), 1 - (1 - p) * (1 - p))).toBe(true);
            expect(Object.is(easeOutCubic(p), 1 - (1 - p) ** 3)).toBe(true);
            expect(Object.is(smoothstep(p), p * p * (3 - 2 * p))).toBe(true);
        }
    });
});
