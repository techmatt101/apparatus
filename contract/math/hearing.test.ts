import { describe, expect, it } from 'vitest';
import { audibility, HEARING_MARGIN } from './hearing';

/** A 1200 x 600 screen, so sounds carry 600px past its edge. */
const VIEW = { left: 0, top: 0, right: 1200, bottom: 600 };

describe('audibility', () => {
    it('is full volume anywhere on screen, and just past its edge', () => {
        expect(audibility({ x: 600, y: 300 }, VIEW)).toBe(1);
        expect(audibility({ x: 0, y: 0 }, VIEW)).toBe(1);
        expect(audibility({ x: 1200 + HEARING_MARGIN, y: 300 }, VIEW)).toBe(1);
    });

    it('fades with the distance past the edge of the screen', () => {
        const near = audibility({ x: 1200 + HEARING_MARGIN + 100, y: 300 }, VIEW);
        const further = audibility({ x: 1200 + HEARING_MARGIN + 400, y: 300 }, VIEW);
        expect(near).toBeGreaterThan(further);
        expect(near).toBeLessThan(1);
        expect(further).toBeGreaterThan(0);
        // The same distance off any side sounds the same.
        expect(audibility({ x: 600, y: -HEARING_MARGIN - 100 }, VIEW)).toBeCloseTo(near);
    });

    it('is silent from half a screen width past the edge', () => {
        expect(audibility({ x: 1200 + HEARING_MARGIN + 600, y: 300 }, VIEW)).toBe(0);
        expect(audibility({ x: -5000, y: 300 }, VIEW)).toBe(0);
        expect(audibility({ x: 1700, y: 1100 }, VIEW)).toBe(0);
    });

    it('carries further off screen when given a longer reach, fading over the longer way', () => {
        const far = { x: 1200 + HEARING_MARGIN + 800, y: 300 };
        expect(audibility(far, VIEW)).toBe(0);
        expect(audibility(far, VIEW, 1600)).toBeCloseTo(0.25);
        expect(audibility({ x: 1200 + HEARING_MARGIN + 1600, y: 300 }, VIEW, 1600)).toBe(0);
        // Still full volume on screen.
        expect(audibility({ x: 600, y: 300 }, VIEW, 1600)).toBe(1);
    });

    it('is no different with a reach shorter than half the screen', () => {
        for (const x of [1200 + HEARING_MARGIN + 100, 1200 + HEARING_MARGIN + 400, 1200 + HEARING_MARGIN + 600]) {
            expect(audibility({ x, y: 300 }, VIEW, 200)).toBe(audibility({ x, y: 300 }, VIEW));
        }
    });
});
